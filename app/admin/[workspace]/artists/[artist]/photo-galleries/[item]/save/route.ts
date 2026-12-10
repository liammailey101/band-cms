import { contentItemAction } from "@/admin/content-routes";
import { galleryInput } from "@/admin/gallery-form";
import { savePhotoGalleryDraft } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Save the Photo gallery form (with photos added, removed or reordered) to its Draft. */
export const POST = contentItemAction("photo-galleries", "saved", ({ signedIn, artistId, itemId, form }) =>
  savePhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, galleryInput(form)),
);
