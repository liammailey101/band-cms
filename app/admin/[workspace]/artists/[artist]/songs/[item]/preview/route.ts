import { contentDraftPreview } from "@/admin/content-routes";
import { songInput } from "@/admin/song-form";
import { saveSongDraft } from "@/content/songs";
import { getDb } from "@/db/client";

/** Save the Song form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("songs", "song", ({ signedIn, artistId, itemId, form }) =>
  saveSongDraft(getDb(), signedIn.staff, artistId, itemId, songInput(form)),
);
