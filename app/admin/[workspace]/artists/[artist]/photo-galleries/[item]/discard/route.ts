import { contentItemAction } from "@/admin/content-routes";
import { discardPhotoGalleryDraft } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Throw away the live Photo gallery's unpublished changes. */
export const POST = contentItemAction("photo-galleries", "discarded", ({ signedIn, artistId, itemId }) => discardPhotoGalleryDraft(getDb(), signedIn.staff, artistId, itemId));
