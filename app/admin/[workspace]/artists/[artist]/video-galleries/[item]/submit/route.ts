import { contentItemAction } from "@/admin/content-routes";
import { videoGalleryInput } from "@/admin/video-gallery-form";
import { saveVideoGalleryDraft } from "@/content/video-galleries";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Video gallery form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("video-galleries", "submitted", async ({ signedIn, artistId, itemId, form }) => {
  await saveVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, videoGalleryInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "video-gallery", itemId);
});
