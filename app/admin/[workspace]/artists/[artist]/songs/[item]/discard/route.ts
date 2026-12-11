import { contentItemAction } from "@/admin/content-routes";
import { discardSongDraft } from "@/content/songs";
import { getDb } from "@/db/client";

/** Throw away the live Song's unpublished changes. */
export const POST = contentItemAction("songs", "discarded", ({ signedIn, artistId, itemId }) => discardSongDraft(getDb(), signedIn.staff, artistId, itemId));
