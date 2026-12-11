import { contentItemAction } from "@/admin/content-routes";
import { songInput } from "@/admin/song-form";
import { saveSongDraft } from "@/content/songs";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Song form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("songs", "submitted", async ({ signedIn, artistId, itemId, form }) => {
  await saveSongDraft(getDb(), signedIn.staff, artistId, itemId, songInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "song", itemId);
});
