import { checkFields } from "@/admin/forms/problems";
import { searchWhere } from "../db/like";
import type { ListFilter } from "./lists/list-filter";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { countRows, fetchPage, limited, type PageRequest, type Paged } from "@/db/paging";
import type { Db } from "../db/client";
import type { Tx } from "../content/draft-engine";
import { artists, pages, sites } from "../db/schema";
import { startSiteTheme } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { ADMIN_LABEL, PLATFORM_LABEL, PREVIEW_LABEL } from "../routing/route-request";
import { log } from "../observability/log";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";
import { applyWireframes } from "../wireframes/apply-wireframes";
import type { WireframeChoice } from "../wireframes/wireframes";
import { mainSiteIds } from "../sites/main-site";


/** Labels that can never be a Site's free address: they belong to the platform itself. */
const RESERVED_SUBDOMAINS = new Set([ADMIN_LABEL, PLATFORM_LABEL, PREVIEW_LABEL, "www", "api", "app", "mail", "static", "assets"]);
const SUBDOMAIN_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type ArtistWithSites = {
  id: string;
  name: string;
  /** Whether Artist contributors may sign in for this Artist, and whether their Drafts need Approval. */
  contributorsEnabled: boolean;
  contributorApproval: boolean;
  /** By name; `isMain` marks the Artist's Main Site (src/sites/main-site.ts). */
  sites: { id: string; name: string; subdomain: string; isMain: boolean }[];
};

const ARTIST_FIELDS = {
  id: artists.id,
  name: artists.name,
  contributorsEnabled: artists.contributorsEnabled,
  contributorApproval: artists.contributorApproval,
};

/** The Workspace's Artists by name, each with its Sites by name. */
export async function listArtistsWithSites(
  db: Db,
  workspaceId: string,
  options: { only?: string[]; page?: PageRequest; filter?: ListFilter } = {},
): Promise<Paged<ArtistWithSites>> {
  const filter = options.filter ?? {};
  const where = and(
    eq(artists.workspaceId, workspaceId),
    options.only ? (options.only.length > 0 ? inArray(artists.id, options.only) : sql`false`) : undefined,
    searchWhere(filter.q, artists.name),
  );
  const order = filter.sort === "newest" ? [desc(artists.createdAt), desc(artists.id)] : [asc(artists.name), asc(artists.id)];
  return fetchPage(options.page, () => countRows(db, artists, where), async (limit, offset) =>
    withSites(db, await limited(db.select(ARTIST_FIELDS).from(artists).where(where).orderBy(...order).$dynamic(), limit, offset)),
  );
}

/** Each Artist with its Sites, by Site name, marking each Artist's Main Site. */
async function withSites(db: Db, found: Omit<ArtistWithSites, "sites">[]): Promise<ArtistWithSites[]> {
  if (found.length === 0) return [];

  const artistIds = found.map((a) => a.id);
  const [artistSites, mainSites] = await Promise.all([
    db
      .select({ id: sites.id, artistId: sites.artistId, name: sites.name, subdomain: sites.subdomain })
      .from(sites)
      .where(inArray(sites.artistId, artistIds))
      .orderBy(asc(sites.name)),
    mainSiteIds(db, artistIds),
  ]);

  return found.map((artist) => ({
    ...artist,
    sites: artistSites
      .filter((s) => s.artistId === artist.id)
      .map(({ id, name, subdomain }) => ({ id, name, subdomain, isMain: mainSites.get(artist.id) === id })),
  }));
}

/** One of the Workspace's Artists with its Sites, or null if the Workspace has no such Artist. */
export async function findArtist(
  db: Db,
  workspaceId: string,
  artistId: string,
): Promise<ArtistWithSites | null> {
  if (!isUuid(artistId)) return null;
  const [artist] = await db
    .select(ARTIST_FIELDS)
    .from(artists)
    .where(and(eq(artists.id, artistId), eq(artists.workspaceId, workspaceId)));
  if (!artist) return null;
  const [withTheirSites] = await withSites(db, [artist]);
  return withTheirSites;
}

export async function createArtist(db: Db, workspaceId: string, input: { name: string }) {
  const [artist] = await db
    .insert(artists)
    .values({ workspaceId, name: requireName(input.name) })
    .returning({ id: artists.id, name: artists.name });
  log.info("artist.created", { workspaceId, artistId: artist.id });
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
    .where(artistInWorkspace(workspaceId, artistId))
    .returning({ id: artists.id });
  if (updated.length === 0) throw notFound();
  log.info("artist.renamed", { workspaceId, artistId });
}

/**
 * Turn Artist contributors on or off for an Artist, and choose whether their
 * Drafts need Approval. Turning contributors off keeps their roles but stops
 * them counting: those people lose the Artist until it is turned on again.
 */
export async function setContributorSettings(
  db: Db,
  workspaceId: string,
  artistId: string,
  input: { enabled: boolean; approval: boolean },
) {
  const updated = await db
    .update(artists)
    .set({ contributorsEnabled: input.enabled, contributorApproval: input.approval })
    .where(artistInWorkspace(workspaceId, artistId))
    .returning({ id: artists.id });
  if (updated.length === 0) throw notFound();
  log.info("artist.contributor_settings_changed", { workspaceId, artistId, enabled: input.enabled, approval: input.approval });
}

/** Remove an Artist with all its Sites and everything on them. */
export async function removeArtist(db: Db, workspaceId: string, artistId: string) {
  const removed = await db
    .delete(artists)
    .where(artistInWorkspace(workspaceId, artistId))
    .returning({ id: artists.id });
  if (removed.length === 0) throw notFound();
  log.info("artist.removed", { workspaceId, artistId });
}

/**
 * Create a Site for one of the Workspace's Artists. It is live at once at its
 * free platform address, `<subdomain>.<PLATFORM_DOMAIN>`, in the plain
 * greyscale look until its look is designed (ADR 0014): built from
 * `wireframes` when given, else with just an empty home Page.
 */
export async function createSite(
  db: Db,
  workspaceId: string,
  artistId: string,
  input: { name: string; subdomain: string },
  options: { createdBy?: string | null; wireframes?: WireframeChoice } = {},
) {
  const fields = checkedSiteFields(input);
  const site = await db.transaction((tx) => insertSite(tx, workspaceId, artistId, fields, options));
  log.info("site.created", { workspaceId, artistId, siteId: site.id, subdomain: site.subdomain, siteWireframe: options.wireframes?.site ?? null });
  return site;
}

/** A new Site's name and address, checked; every field is checked, so a refused form lists all its problems at once. */
export function checkedSiteFields(input: { name: string; subdomain: string }) {
  return checkFields({
    name: () => requireName(input.name),
    subdomain: () => requireSubdomain(input.subdomain),
  });
}

/**
 * Add a Site with checked fields inside the caller's transaction: built from
 * wireframes (published, unless `publish: false` keeps every Page a Draft and
 * the Theme unpublished), or a single home Page.
 */
export async function insertSite(
  tx: Tx,
  workspaceId: string,
  artistId: string,
  fields: { name: string; subdomain: string },
  options: { createdBy?: string | null; wireframes?: WireframeChoice; customCss?: string; publish?: boolean } = {},
) {
  const [artist] = await tx
    .select({ id: artists.id })
    .from(artists)
    .where(artistInWorkspace(workspaceId, artistId));
  if (!artist) throw notFound();

  const [site] = await tx
    .insert(sites)
    .values({ artistId: artist.id, name: fields.name, subdomain: fields.subdomain })
    .onConflictDoNothing({ target: sites.subdomain })
    .returning({ id: sites.id, name: sites.name, subdomain: sites.subdomain });
  if (!site) throw new WorkspaceError("address-taken", "subdomain");

  if (options.wireframes) await applyWireframes(tx, site, options.wireframes, { createdBy: options.createdBy, customCss: options.customCss, publish: options.publish });
  else {
    await tx.insert(pages).values({ siteId: site.id, path: "/", title: fields.name, publishedAt: new Date() });
    await startSiteTheme(tx, site.id, { tokens: WIREFRAME_TOKENS, customCss: "" }, options.createdBy);
  }
  return site;
}

/** Where-clause for one Artist of this Workspace; an id that cannot be one is not found. */
function artistInWorkspace(workspaceId: string, artistId: string) {
  if (!isUuid(artistId)) throw notFound();
  return and(eq(artists.id, artistId), eq(artists.workspaceId, workspaceId));
}

function notFound() {
  return new WorkspaceError("artist-not-found");
}

function requireName(raw: string) {
  const name = raw.trim();
  if (!name) throw new WorkspaceError("name-missing", "name");
  if (name.length > 200) throw new WorkspaceError("name-too-long", "name");
  return name;
}

function requireSubdomain(raw: string) {
  const subdomain = raw.trim().toLowerCase();
  if (!SUBDOMAIN_PATTERN.test(subdomain)) throw new WorkspaceError("address-invalid", "subdomain");
  if (RESERVED_SUBDOMAINS.has(subdomain)) throw new WorkspaceError("address-reserved", "subdomain");
  return subdomain;
}
