import { contentItemAction } from "@/admin/content-routes";
import { discardReleaseDraft } from "@/content/releases";
import { getDb } from "@/db/client";

/** Throw away the live Release's unpublished changes. */
export const POST = contentItemAction("releases", "discarded", ({ signedIn, artistId, itemId }) => discardReleaseDraft(getDb(), signedIn.staff, artistId, itemId));
