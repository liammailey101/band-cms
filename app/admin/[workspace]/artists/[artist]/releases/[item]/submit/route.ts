import { contentItemAction } from "@/admin/content-routes";
import { releaseInput } from "@/admin/release-form";
import { saveReleaseDraft } from "@/content/releases";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Release form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("releases", "submitted", async ({ signedIn, artistId, itemId, form }) => {
  await saveReleaseDraft(getDb(), signedIn.staff, artistId, itemId, releaseInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "release", itemId);
});
