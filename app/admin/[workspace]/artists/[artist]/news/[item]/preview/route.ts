import { contentDraftPreview } from "@/admin/content-routes";
import { saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { draftInput } from "../draft-input";

/** Save the post form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("news", "news", ({ signedIn, artistId, itemId, field }) =>
  saveNewsDraft(getDb(), signedIn.staff, artistId, itemId, draftInput(field)),
);
