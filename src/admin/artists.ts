import { and, asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, pages, sites } from "../db/schema";

/**
 * A request the Workspace cannot carry out, with a message fit to show the
 * Workspace owner. Also thrown for an Artist that is not in this Workspace,
 * so another Workspace's Artists look exactly like ones that do not exist.
 */
export class WorkspaceError extends Error {
  constructor(
    readonly code: WorkspaceErrorCode,
    message = WORKSPACE_ERROR_MESSAGES[code],
  ) {
    super(message);
  }
}

/** Every message the admin screens may show for a refused request, by code. */
export const WORKSPACE_ERROR_MESSAGES = {
  "artist-not-found": "That Artist is not in this Workspace.",
  "name-missing": "Give it a name.",
  "name-too-long": "Names must be 200 characters or fewer.",
  "address-invalid":
    "An address can use only letters, numbers and hyphens, must start and end with a letter or number, and must be 63 characters or fewer.",
  "address-reserved": "That address is reserved for Band CMS itself. Choose another.",
  "address-taken": "That address is already in use. Choose another.",
} as const;
export type WorkspaceErrorCode = keyof typeof WORKSPACE_ERROR_MESSAGES;

/** The message for a code from a query string, or null if it is not one of ours. */
export function workspaceErrorMessage(code: string | undefined) {
  return code && Object.hasOwn(WORKSPACE_ERROR_MESSAGES, code)
    ? WORKSPACE_ERROR_MESSAGES[code as WorkspaceErrorCode]
    : null;
}

/** Labels that can never be a Site's free address: they belong to the platform itself. */
const RESERVED_SUBDOMAINS = new Set(["admin", "www", "api", "app", "mail", "static", "assets"]);
const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ArtistWithSites = {
  id: string;
  name: string;
  sites: { id: string; name: string; subdomain: string }[];
};

/** The Workspace's Artists by name, each with its Sites by name. */
export async function listArtistsWithSites(db: Db, workspaceId: string): Promise<ArtistWithSites[]> {
  const found = await db
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    .where(eq(artists.workspaceId, workspaceId))
    .orderBy(asc(artists.name));
  if (found.length === 0) return [];

  const artistSites = await db
    .select({ id: sites.id, artistId: sites.artistId, name: sites.name, subdomain: sites.subdomain })
    .from(sites)
    .where(inArray(sites.artistId, found.map((a) => a.id)))
    .orderBy(asc(sites.name));

  return found.map((artist) => ({
    ...artist,
    sites: artistSites
      .filter((s) => s.artistId === artist.id)
      .map(({ id, name, subdomain }) => ({ id, name, subdomain })),
  }));
}

/** One of the Workspace's Artists with its Sites, or null if the Workspace has no such Artist. */
export async function findArtist(db: Db, workspaceId: string, artistId: string) {
  if (!UUID_PATTERN.test(artistId)) return null;
  const all = await listArtistsWithSites(db, workspaceId);
  return all.find((a) => a.id === artistId) ?? null;
}

export async function createArtist(db: Db, workspaceId: string, input: { name: string }) {
  const [artist] = await db
    .insert(artists)
    .values({ workspaceId, name: requireName(input.name) })
    .returning({ id: artists.id, name: artists.name });
  return artist;
}

export async function renameArtist(
  db: Db,
  workspaceId: string,
  artistId: string,
  input: { name: string },
) {
  const name = requireName(input.name);
  const updated = await db
    .update(artists)
    .set({ name })
    .where(ownArtist(workspaceId, artistId))
    .returning({ id: artists.id });
  if (updated.length === 0) throw notFound();
}

/** Remove an Artist with all its Sites and everything on them. */
export async function removeArtist(db: Db, workspaceId: string, artistId: string) {
  const removed = await db
    .delete(artists)
    .where(ownArtist(workspaceId, artistId))
    .returning({ id: artists.id });
  if (removed.length === 0) throw notFound();
}

/**
 * Create a Site for one of the Workspace's Artists. It is live at once at its
 * free platform address, `<subdomain>.<PLATFORM_DOMAIN>`, with an empty
 * published home Page.
 */
export async function createSite(
  db: Db,
  workspaceId: string,
  artistId: string,
  input: { name: string; subdomain: string },
) {
  const name = requireName(input.name);
  const subdomain = requireSubdomain(input.subdomain);

  return db.transaction(async (tx) => {
    const [artist] = await tx
      .select({ id: artists.id })
      .from(artists)
      .where(ownArtist(workspaceId, artistId));
    if (!artist) throw notFound();

    const [site] = await tx
      .insert(sites)
      .values({ artistId: artist.id, name, subdomain })
      .onConflictDoNothing({ target: sites.subdomain })
      .returning({ id: sites.id, name: sites.name, subdomain: sites.subdomain });
    if (!site) throw new WorkspaceError("address-taken");

    await tx.insert(pages).values({ siteId: site.id, path: "/", title: name, publishedAt: new Date() });
    return site;
  });
}

function ownArtist(workspaceId: string, artistId: string) {
  if (!UUID_PATTERN.test(artistId)) throw notFound();
  return and(eq(artists.id, artistId), eq(artists.workspaceId, workspaceId));
}

function notFound() {
  return new WorkspaceError("artist-not-found");
}

function requireName(raw: string) {
  const name = raw.trim();
  if (!name) throw new WorkspaceError("name-missing");
  if (name.length > 200) throw new WorkspaceError("name-too-long");
  return name;
}

function requireSubdomain(raw: string) {
  const subdomain = raw.trim().toLowerCase();
  if (!SUBDOMAIN_PATTERN.test(subdomain)) throw new WorkspaceError("address-invalid");
  if (RESERVED_SUBDOMAINS.has(subdomain)) throw new WorkspaceError("address-reserved");
  return subdomain;
}
