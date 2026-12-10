import { contentItemAction } from "@/admin/content-routes";
import { unpublishGig } from "@/content/gigs";
import { getDb } from "@/db/client";

/** Take the Gig off every Site, keeping it as a Draft. */
export const POST = contentItemAction("gigs", "unpublished", ({ signedIn, artistId, itemId }) => unpublishGig(getDb(), signedIn.staff, artistId, itemId));
