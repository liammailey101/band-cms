import { contentItemAction } from "@/admin/content-routes";
import { requestOnSubmit } from "@/admin/social-on-publish";
import { gigInput } from "@/admin/gig-form";
import { saveGigDraft } from "@/content/gigs";
import { submitForApproval } from "@/content/approvals";
import { getDb } from "@/db/client";

/** Save the Gig form, then ask Staff to approve it (an Artist contributor's way to publish). */
export const POST = contentItemAction("gigs", "submitted", async (input) => {
  const { signedIn, artistId, itemId, field } = input;
  await saveGigDraft(getDb(), signedIn.staff, artistId, itemId, gigInput(field));
  await submitForApproval(getDb(), signedIn.staff, artistId, "gig", itemId);
  await requestOnSubmit(input, "gig");
});
