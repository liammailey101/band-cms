import { contentItemAction } from "@/admin/content-routes";
import { unpublishPhotoGallery } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

/** Take the Photo gallery off every Site, keeping it as a Draft. */
export const POST = contentItemAction("photo-galleries", "unpublished", ({ signedIn, artistId, itemId }) => unpublishPhotoGallery(getDb(), signedIn.staff, artistId, itemId));
