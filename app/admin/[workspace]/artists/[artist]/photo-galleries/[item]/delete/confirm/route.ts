import { contentItemAction } from "@/admin/content-routes";
import { deletePhotoGallery } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Delete the Photo gallery for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("photo-galleries", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deletePhotoGallery(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/photo-galleries?deleted=1`;
});
