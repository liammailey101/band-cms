import { contentItemAction } from "@/admin/content-routes";
import { discardGigDraft } from "@/content/gigs";
import { getDb } from "@/db/client";

/** Throw away the live Gig's unpublished changes. */
export const POST = contentItemAction("gigs", "discarded", ({ signedIn, artistId, itemId }) => discardGigDraft(getDb(), signedIn.staff, artistId, itemId));
