import { contentItemAction } from "@/admin/content-routes";
import { songInput } from "@/admin/song-form";
import { saveSongDraft } from "@/content/songs";
import { getDb } from "@/db/client";

/** Save the Song form to its Draft. */
export const POST = contentItemAction("songs", "saved", ({ signedIn, artistId, itemId, form }) =>
  saveSongDraft(getDb(), signedIn.staff, artistId, itemId, songInput(form)),
);
