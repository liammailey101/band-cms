import { contentItemAction } from "@/admin/content-routes";
import { galleryInput } from "@/admin/gallery-form";
import { publishPhotoGallery, savePhotoGalleryDraft } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Save the Photo gallery form, then publish it on every Site of the Artist. */
export const POST = contentItemAction("photo-galleries", "published", async ({ signedIn, artistId, itemId, form }) => {
  await savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form));
  await publishPhotoGallery(getDb(), signedIn.staff, artistId, itemId);
});
