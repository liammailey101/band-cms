import { saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { contentItemAction } from "@/admin/content-routes";
import { draftInput } from "../draft-input";

/** Save the post form to its Draft. */
export const POST = contentItemAction("news", "saved", ({ signedIn, artistId, itemId, field }) =>
  saveNewsDraft(getDb(), signedIn.staff, artistId, itemId, draftInput(field)),
);
