import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { artistRoles, artists, type ArtistRole } from "../db/schema";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";

/**
 * What Staff may do to one Artist. "edit-content" (gigs, news, releases…) is
 * the Editor's; "edit-design" (Pages and Theme) is the Designer's. Workspace owners may do
 * everything to every Artist in their Workspace.
 */
export type ArtistAction = "edit-content" | "edit-design" | "use-media";

/** "use-media" (upload, pick and tidy the media library) belongs to both roles: Content and Pages both show media. */
const ROLE_ALLOWS: Record<ArtistRole, readonly ArtistAction[]> = {
  editor: ["edit-content", "use-media"],
  designer: ["edit-design", "use-media"],
};

/** The signed-in Staff member, as far as permissions care. */
export type Actor = { id: string; workspaceId: string; isOwner: boolean };

/** What each role is called on admin screens. */
export const ROLE_NAMES: Record<"owner" | ArtistRole, string> = {
  owner: "Workspace owner",
  designer: "Designer",
  editor: "Editor",
};

/** How this Staff member relates to one Artist: "owner", their role, or null if they cannot see it. */
async function accessToArtist(db: Db, actor: Actor, artistId: string): Promise<"owner" | ArtistRole | null> {
  if (!isUuid(artistId)) return null;
  const [found] = await db
    .select({ role: artistRoles.role })
    .from(artists)
    .leftJoin(artistRoles, and(eq(artistRoles.artistId, artists.id), eq(artistRoles.staffId, actor.id)))
    .where(and(eq(artists.id, artistId), eq(artists.workspaceId, actor.workspaceId)));
  if (!found) return null;
  return actor.isOwner ? "owner" : found.role;
}

/** Whether someone with this relation to an Artist ("owner", a role, or none) may do `action` to it. */
export function roleAllows(access: "owner" | ArtistRole | null | undefined, action: ArtistAction) {
  return access === "owner" || (!!access && ROLE_ALLOWS[access].includes(action));
}

/** Whether this Staff member may do `action` to the Artist. */
export async function mayOnArtist(db: Db, actor: Actor, artistId: string, action: ArtistAction) {
  return roleAllows(await accessToArtist(db, actor, artistId), action);
}

/**
 * Refuse unless this Staff member may do `action` to the Artist. Every admin
 * action on an Artist's Content, Pages or Theme calls this on the server.
 * An Artist they cannot see is not found; one they can see but not change is
 * not permitted.
 */
export async function requireOnArtist(db: Db, actor: Actor, artistId: string, action: ArtistAction) {
  const access = await accessToArtist(db, actor, artistId);
  if (access === null) throw new WorkspaceError("artist-not-found");
  if (!roleAllows(access, action)) throw new WorkspaceError("not-permitted");
}

/** The Artists this Staff member sees, by name: all of them for an owner, else those they hold a role on. */
export async function listVisibleArtists(
  db: Db,
  actor: Actor,
): Promise<{ id: string; name: string; role: "owner" | ArtistRole }[]> {
  if (actor.isOwner) {
    const all = await db
      .select({ id: artists.id, name: artists.name })
      .from(artists)
      .where(eq(artists.workspaceId, actor.workspaceId))
      .orderBy(asc(artists.name));
    return all.map((a) => ({ ...a, role: "owner" as const }));
  }
  return db
    .select({ id: artists.id, name: artists.name, role: artistRoles.role })
    .from(artistRoles)
    .innerJoin(artists, eq(artistRoles.artistId, artists.id))
    .where(and(eq(artistRoles.staffId, actor.id), eq(artists.workspaceId, actor.workspaceId)))
    .orderBy(asc(artists.name));
}
