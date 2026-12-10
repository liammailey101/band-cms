import { contentItemAction } from "@/admin/content-routes";
import { galleryInput } from "@/admin/gallery-form";
import { savePhotoGalleryDraft } from "@/content/photo-galleries";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Photo gallery form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("photo-galleries", "submitted", async ({ signedIn, artistId, itemId, form }) => {
  await savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "photo-gallery", itemId);
});
