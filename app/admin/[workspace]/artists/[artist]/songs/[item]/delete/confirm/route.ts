import { contentItemAction } from "@/admin/content-routes";
import { deleteSong } from "@/content/songs";
import { getDb } from "@/db/client";

/** Delete the Song for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("songs", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deleteSong(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/songs?deleted=1`;
});
