import { saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { newsPostAction } from "../../news-routes";
import { draftInput } from "../draft-input";

/** Save the post form to its Draft. */
export const POST = newsPostAction("saved", ({ signedIn, artistId, postId, field }) =>
  saveNewsDraft(getDb(), signedIn.staff, artistId, postId, draftInput(field)),
);
