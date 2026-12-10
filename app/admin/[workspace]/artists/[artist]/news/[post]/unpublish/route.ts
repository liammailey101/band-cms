import { unpublishNewsPost } from "@/content/news";
import { getDb } from "@/db/client";
import { newsPostAction } from "../../news-routes";

/** Take the post off every Site, keeping it as a Draft. */
export const POST = newsPostAction("unpublished", ({ signedIn, artistId, postId }) => unpublishNewsPost(getDb(), signedIn.staff, artistId, postId));
