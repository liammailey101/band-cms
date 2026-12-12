import { contentDraftSave } from "@/admin/content-routes";
import { videoGalleryInput } from "@/admin/video-gallery-form";
import { saveVideoGalleryDraft } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Save the Video gallery form (with videos added, removed or reordered) to its Draft. */
export const POST = contentDraftSave("video-galleries", ({ signedIn, artistId, itemId, form }) =>
  saveVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, videoGalleryInput(form)),
);
