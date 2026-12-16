import { contentDraftPreview } from "@/admin/content-routes";
import { releaseInput } from "@/admin/release-form";
import { saveReleaseDraft } from "@/content/releases";
import { getDb } from "@/db/client";

/** Save the Release form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("releases", "release", ({ signedIn, artistId, itemId, form }) =>
  saveReleaseDraft(getDb(), signedIn.staff, artistId, itemId, releaseInput(form)),
);
