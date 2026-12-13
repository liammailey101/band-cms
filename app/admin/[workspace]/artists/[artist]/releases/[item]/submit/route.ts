import { contentItemAction } from "@/admin/content-routes";
import { requestOnSubmit } from "@/admin/social-on-publish";
import { releaseInput } from "@/admin/release-form";
import { saveReleaseDraft } from "@/content/releases";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Release form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("releases", "submitted", async (input) => {
  const { signedIn, artistId, itemId, form } = input;
  await saveReleaseDraft(getDb(), signedIn.staff, artistId, itemId, releaseInput(form));
  await submitForApproval(getDb(), signedIn.staff, artistId, "release", itemId);
  await requestOnSubmit(input, "release");
});
