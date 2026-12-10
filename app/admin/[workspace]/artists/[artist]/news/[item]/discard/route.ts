import { discardNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { contentItemAction } from "@/admin/content-routes";

/** Throw away the live post's unpublished changes. */
export const POST = contentItemAction("news", "discarded", ({ signedIn, artistId, itemId }) => discardNewsDraft(getDb(), signedIn.staff, artistId, itemId));
