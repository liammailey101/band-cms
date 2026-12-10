import { contentItemAction } from "@/admin/content-routes";
import { deleteRelease } from "@/content/releases";
import { getDb } from "@/db/client";

/** Delete the Release for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("releases", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deleteRelease(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/releases?deleted=1`;
});
