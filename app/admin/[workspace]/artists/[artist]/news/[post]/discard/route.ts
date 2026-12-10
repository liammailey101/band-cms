import { discardNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { newsPostAction } from "../../news-routes";

/** Throw away the live post's unpublished changes. */
export const POST = newsPostAction("discarded", ({ signedIn, artistId, postId }) => discardNewsDraft(getDb(), signedIn.staff, artistId, postId));
