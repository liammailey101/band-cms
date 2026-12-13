import { contentItemAction } from "@/admin/content-routes";
import { requestOnSubmit } from "@/admin/social-on-publish";
import { galleryInput } from "@/admin/gallery-form";
import { savePhotoGalleryDraft } from "@/content/photo-galleries";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Photo gallery form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("photo-galleries", "submitted", async (input) => {
  const { signedIn, artistId, itemId, form } = input;
  await savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "photo-gallery", itemId);
  await requestOnSubmit(input, "photo-gallery");
});
