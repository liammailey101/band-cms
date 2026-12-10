import { contentItemAction } from "@/admin/content-routes";
import { videoGalleryInput } from "@/admin/video-gallery-form";
import { saveVideoGalleryDraft } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Save the Video gallery form (with videos added, removed or reordered) to its Draft. */
export const POST = contentItemAction("video-galleries", "saved", ({ signedIn, artistId, itemId, form }) =>
  saveVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, videoGalleryInput(form)),
);
