import { deleteNewsPost } from "@/content/news";
import { getDb } from "@/db/client";
import { newsPostAction } from "../../../news-routes";

/** Delete the post for good, once the delete screen has confirmed it. */
export const POST = newsPostAction("deleted", async ({ signedIn, artistId, postId }) => {
  await deleteNewsPost(getDb(), signedIn.staff, artistId, postId);
  return `/artists/${encodeURIComponent(artistId)}/news?deleted=1`;
});
