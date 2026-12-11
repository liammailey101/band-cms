import { contentItemAction } from "@/admin/content-routes";
import { unpublishSong } from "@/content/songs";
import { getDb } from "@/db/client";

/** Take the Song off every Site, keeping it as a Draft. */
export const POST = contentItemAction("songs", "unpublished", ({ signedIn, artistId, itemId }) => unpublishSong(getDb(), signedIn.staff, artistId, itemId));
