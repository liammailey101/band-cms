import { contentItemAction } from "@/admin/content-routes";
import { discardVideoGalleryDraft } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Throw away the live Video gallery's unpublished changes. */
export const POST = contentItemAction("video-galleries", "discarded", ({ signedIn, artistId, itemId }) => discardVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId));
