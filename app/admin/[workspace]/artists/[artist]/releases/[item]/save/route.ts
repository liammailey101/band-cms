import { contentDraftSave } from "@/admin/content-routes";
import { releaseInput } from "@/admin/release-form";
import { saveReleaseDraft } from "@/content/releases";
import { getDb } from "@/db/client";

/** Save the Release form to its Draft. */
export const POST = contentDraftSave("releases", ({ signedIn, artistId, itemId, form }) =>
  saveReleaseDraft(getDb(), signedIn.staff, artistId, itemId, releaseInput(form)),
);
