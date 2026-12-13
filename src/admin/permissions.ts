import { cache } from "react";
import { and, asc, eq, ne, or } from "drizzle-orm";
import type { Db } from "../db/client";
import { artistRoles, artists, type ArtistRole } from "../db/schema";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";

/**
 * What Staff may do to one Artist:
 * - "edit-content": add and change Content (gigs, news, releases…) as Drafts;
 * - "publish-content": put Content live, take it off or delete it once live;
 * - "edit-live-content": change what goes live as soon as it is saved (profile, Line-up, press quotes, the hand-set order of galleries);
 * - "approve-content": approve or send back an Artist contributor's Drafts;
 * - "edit-design": Pages and Theme;
 * - "use-media": upload, pick and tidy the media library, tagging media as they go;
 * - "manage-tags": rename, merge and delete the Artist's media tags (not contributors);
 * - "view-fans": see the Artist's Fans (personal data: owners and Editors only);
 * - "delete-fans": permanently delete a Fan and their personal data on request (owners and Editors only);
 * - "manage-mailing-list": connect the Artist's Mailchimp or Kit account and pick its list (owners and Editors only);
 * - "manage-presale-codes": add, change and delete presale codes for the Artist's Fans (owners and Editors only);
 * - "view-enquiries": read and delete what visitors sent with enquiry forms (personal data: owners and Editors only);
 * - "manage-gig-sync": connect the Artist's Bandsintown, whose Gigs then go live by themselves (owners and Editors only);
 * - "manage-social": connect and disconnect the Artist's Social accounts and set its default networks (owners and Editors only);
 * - "view-analytics": see the Site analytics of the Artist's Sites (owners, Editors and Designers).
 * Workspace owners may do everything to every Artist in their Workspace.
 */
export type ArtistAction = "edit-content" | "publish-content" | "edit-live-content" | "approve-content" | "edit-design" | "use-media" | "manage-tags" | "view-fans" | "delete-fans" | "manage-presale-codes" | "manage-mailing-list" | "view-enquiries" | "manage-gig-sync" | "manage-social" | "view-analytics";

/**
 * How one Staff member relates to one Artist. `approval` is the Artist's
 * setting for whether contributors' Drafts need Approval; it matters only
 * to contributors.
 */
export type ArtistAccess = { role: "owner" | ArtistRole; approval: boolean };

/** "use-media" belongs to every role: Content and Pages both show media. */
const ROLE_ALLOWS: Record<ArtistRole, readonly ArtistAction[]> = {
  editor: ["edit-content", "publish-content", "edit-live-content", "approve-content", "use-media", "manage-tags", "view-fans", "delete-fans", "manage-presale-codes", "manage-mailing-list", "view-enquiries", "manage-gig-sync", "manage-social", "view-analytics"],
  designer: ["edit-design", "use-media", "manage-tags", "view-analytics"],
  contributor: ["edit-content", "use-media"],
};

/** What a contributor may also do when their Drafts need no Approval: they go live directly. */
const DIRECT_CONTRIBUTOR_ALLOWS: readonly ArtistAction[] = ["publish-content", "edit-live-content"];

/** The signed-in Staff member, as far as permissions care. */
export type Actor = { id: string; workspaceId: string; isOwner: boolean };

/** What each role is called on admin screens. */
export const ROLE_NAMES: Record<"owner" | ArtistRole, string> = {
  owner: "Workspace owner",
  designer: "Designer",
  editor: "Editor",
  contributor: "Artist contributor",
};

/** How this Staff member relates to one Artist, or null if they cannot see it (a contributor's role counts only while the Artist allows contributors). */
export function accessToArtist(db: Pick<Db, "select">, actor: Actor, artistId: string): Promise<ArtistAccess | null> {
  return accessLookup(db, actor.id, actor.workspaceId, actor.isOwner, artistId);
}

// Looked up once per admin page render (#157): the layout, the page and each loader all check access.
const accessLookup = cache(async (db: Pick<Db, "select">, staffId: string, workspaceId: string, isOwner: boolean, artistId: string): Promise<ArtistAccess | null> => {
  if (!isUuid(artistId)) return null;
  const [found] = await db
    .select({ role: artistRoles.role, enabled: artists.contributorsEnabled, approval: artists.contributorApproval })
    .from(artists)
    .leftJoin(artistRoles, and(eq(artistRoles.artistId, artists.id), eq(artistRoles.staffId, staffId)))
    .where(and(eq(artists.id, artistId), eq(artists.workspaceId, workspaceId)));
  if (!found) return null;
  if (isOwner) return { role: "owner", approval: found.approval };
  if (!found.role || (found.role === "contributor" && !found.enabled)) return null;
  return { role: found.role, approval: found.approval };
});

/** Whether someone with this access to an Artist may do `action` to it. */
export function roleAllows(access: ArtistAccess | null | undefined, action: ArtistAction) {
  if (!access) return false;
  if (access.role === "owner") return true;
  if (ROLE_ALLOWS[access.role].includes(action)) return true;
  return access.role === "contributor" && !access.approval && DIRECT_CONTRIBUTOR_ALLOWS.includes(action);
}

/** Whether this Staff member may do `action` to the Artist. */
export async function mayOnArtist(db: Pick<Db, "select">, actor: Actor, artistId: string, action: ArtistAction) {
  return roleAllows(await accessToArtist(db, actor, artistId), action);
}

/**
 * Refuse unless this Staff member may do `action` to the Artist. Every admin
 * action on an Artist's Content, Pages or Theme calls this on the server.
 * An Artist they cannot see is not found; one they can see but not change is
 * not permitted.
 */
export async function requireOnArtist(db: Pick<Db, "select">, actor: Actor, artistId: string, action: ArtistAction) {
  const access = await accessToArtist(db, actor, artistId);
  if (access === null) throw new WorkspaceError("artist-not-found");
  if (!roleAllows(access, action)) throw new WorkspaceError("not-permitted");
}

/** The Artists this Staff member sees, by name, with their access: all of them for an owner, else those they hold a role on. */
export async function listVisibleArtists(db: Db, actor: Actor): Promise<{ id: string; name: string; access: ArtistAccess }[]> {
  if (actor.isOwner) {
    const all = await db
      .select({ id: artists.id, name: artists.name, approval: artists.contributorApproval })
      .from(artists)
      .where(eq(artists.workspaceId, actor.workspaceId))
      .orderBy(asc(artists.name));
    return all.map(({ id, name, approval }) => ({ id, name, access: { role: "owner" as const, approval } }));
  }
  const rows = await db
    .select({ id: artists.id, name: artists.name, role: artistRoles.role, approval: artists.contributorApproval })
    .from(artistRoles)
    .innerJoin(artists, eq(artistRoles.artistId, artists.id))
    .where(
      and(
        eq(artistRoles.staffId, actor.id),
        eq(artists.workspaceId, actor.workspaceId),
        // A contributor's role counts only while the Artist allows contributors.
        or(eq(artists.contributorsEnabled, true), ne(artistRoles.role, "contributor")),
      ),
    )
    .orderBy(asc(artists.name));
  return rows.map(({ id, name, role, approval }) => ({ id, name, access: { role, approval } }));
}
