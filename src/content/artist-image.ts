import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { loadArtistMedia } from "../media/media";

/** A chosen image (a cover, artwork) by id; null when none. Only the Artist's own images: anything else would never show on its Sites. */
export async function artistImage(db: Pick<Db, "select">, artistId: string, raw: string, field: string) {
  const id = raw.trim().toLowerCase() || null;
  if (id && !(isUuid(id) && (await loadArtistMedia(db, artistId, [id])).get(id)?.kind === "image")) throw new WorkspaceError("media-not-found", field);
  return id;
}
