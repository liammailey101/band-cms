import { contentItemAction } from "@/admin/content-routes";
import { deleteVideoGallery } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Delete the Video gallery for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("video-galleries", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deleteVideoGallery(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/video-galleries?deleted=1`;
});
