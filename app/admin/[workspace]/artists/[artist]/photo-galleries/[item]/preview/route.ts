import { contentDraftPreview } from "@/admin/content-routes";
import { galleryInput } from "@/admin/gallery-form";
import { savePhotoGalleryDraft } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Save the Photo gallery form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("photo-galleries", "photo-gallery", ({ signedIn, artistId, itemId, form }) =>
  savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form)),
);
