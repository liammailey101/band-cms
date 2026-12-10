import { contentItemAction } from "@/admin/content-routes";
import { submitForApproval } from "@/content/approvals";
import { saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { draftInput } from "../draft-input";

/** Save the post form, then ask Staff to approve it (an Artist contributor's way to publish). Staff choose when it goes live. */
export const POST = contentItemAction("news", "submitted", async ({ signedIn, artistId, itemId, field }) => {
  await saveNewsDraft(getDb(), signedIn.staff, artistId, itemId, draftInput(field));
  await submitForApproval(getDb(), signedIn.staff, artistId, "news", itemId);
});
