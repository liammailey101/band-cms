import { contentItemAction } from "@/admin/content-routes";
import { requestOnSubmit } from "@/admin/social-on-publish";
import { submitForApproval } from "@/content/approvals";
import { saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { draftInput } from "../draft-input";

/** Save the post form, then ask Staff to approve it (an Artist contributor's way to publish). Staff choose when it goes live. */
export const POST = contentItemAction("news", "submitted", async (input) => {
  const { signedIn, artistId, itemId, field } = input;
  await saveNewsDraft(getDb(), signedIn.staff, artistId, itemId, draftInput(field));
  await submitForApproval(getDb(), signedIn.staff, artistId, "news", itemId);
  await requestOnSubmit(input, "news");
});
