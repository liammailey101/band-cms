import { contentItemAction } from "@/admin/content-routes";
import { unpublishVideoGallery } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Take the Video gallery off every Site, keeping it as a Draft. */
export const POST = contentItemAction("video-galleries", "unpublished", ({ signedIn, artistId, itemId }) => unpublishVideoGallery(getDb(), signedIn.staff, artistId, itemId));
