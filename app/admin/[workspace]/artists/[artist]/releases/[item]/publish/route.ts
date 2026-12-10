import { contentItemAction } from "@/admin/content-routes";
import { releaseInput } from "@/admin/release-form";
import { publishRelease, saveReleaseDraft } from "@/content/releases";
import { getDb } from "@/db/client";

/** Save the Release form, then publish it on every Site of the Artist. */
export const POST = contentItemAction("releases", "published", async ({ signedIn, artistId, itemId, form }) => {
  await saveReleaseDraft(getDb(), signedIn.staff, artistId, itemId, releaseInput(form));
  await publishRelease(getDb(), signedIn.staff, artistId, itemId);
});
