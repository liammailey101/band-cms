import { contentItemAction } from "@/admin/content-routes";
import { unpublishRelease } from "@/content/releases";
import { getDb } from "@/db/client";

/** Take the Release off every Site, keeping it as a Draft. */
export const POST = contentItemAction("releases", "unpublished", ({ signedIn, artistId, itemId }) => unpublishRelease(getDb(), signedIn.staff, artistId, itemId));
