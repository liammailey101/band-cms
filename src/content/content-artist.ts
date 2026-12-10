import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists } from "../db/schema";
import { accessToArtist, roleAllows, type Actor, type ArtistAccess } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";

/**
 * The Artist whose Content this is, for those who may edit it, with their
 * access: item screens use it to show Publish or Submit for approval.
 */
export async function contentArtist(db: Db, actor: Actor, artistId: string): Promise<{ id: string; name: string; access: ArtistAccess }> {
  const access = await accessToArtist(db, actor, artistId);
  if (access === null) throw new WorkspaceError("artist-not-found");
  if (!roleAllows(access, "edit-content")) throw new WorkspaceError("not-permitted");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  if (!artist) throw new WorkspaceError("artist-not-found");
  return { ...artist, access };
}
