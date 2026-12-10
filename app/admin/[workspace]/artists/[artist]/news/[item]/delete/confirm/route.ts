import { deleteNewsPost } from "@/content/news";
import { getDb } from "@/db/client";
import { contentItemAction } from "@/admin/content-routes";

/** Delete the post for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("news", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deleteNewsPost(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/news?deleted=1`;
});
