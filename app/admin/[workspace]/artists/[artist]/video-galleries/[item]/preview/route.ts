import { contentDraftPreview } from "@/admin/content-routes";
import { videoGalleryInput } from "@/admin/video-gallery-form";
import { saveVideoGalleryDraft } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Save the Video gallery form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("video-galleries", "video-gallery", ({ signedIn, artistId, itemId, form }) =>
  saveVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, videoGalleryInput(form)),
);
