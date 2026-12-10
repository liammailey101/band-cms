import { unpublishNewsPost } from "@/content/news";
import { getDb } from "@/db/client";
import { contentItemAction } from "@/admin/content-routes";

/** Take the post off every Site, keeping it as a Draft. */
export const POST = contentItemAction("news", "unpublished", ({ signedIn, artistId, itemId }) => unpublishNewsPost(getDb(), signedIn.staff, artistId, itemId));
