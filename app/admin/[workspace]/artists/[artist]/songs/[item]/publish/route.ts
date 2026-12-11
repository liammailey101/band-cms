import { contentItemAction } from "@/admin/content-routes";
import { songInput } from "@/admin/song-form";
import { publishSong, saveSongDraft } from "@/content/songs";
import { getDb } from "@/db/client";

/** Save the Song form, then publish it on every Site of the Artist. */
export const POST = contentItemAction("songs", "published", async ({ signedIn, artistId, itemId, form }) => {
  await saveSongDraft(getDb(), signedIn.staff, artistId, itemId, songInput(form));
  await publishSong(getDb(), signedIn.staff, artistId, itemId);
});
