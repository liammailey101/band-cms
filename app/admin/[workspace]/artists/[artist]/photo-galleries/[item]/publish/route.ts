import { contentItemAction } from "@/admin/content-routes";
import { postOnPublish } from "@/admin/social-on-publish";
import { galleryInput } from "@/admin/gallery-form";
import { publishPhotoGallery, savePhotoGalleryDraft } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Save the Photo gallery form, then publish it on every Site of the Artist. */
export const POST = contentItemAction("photo-galleries", "published", async (input) => {
  const { signedIn, artistId, itemId, form } = input;
  await savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form));
  await publishPhotoGallery(getDb(), signedIn.staff, artistId, itemId);
  return postOnPublish(input, "photo-gallery");
});
