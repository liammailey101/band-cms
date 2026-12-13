import { WorkspaceError } from "@/admin/workspace-error";
import { parseSiteDateTime } from "@/content/dates";
import { publishNewsPost, saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { contentItemAction } from "@/admin/content-routes";
import { postOnPublish } from "@/admin/social-on-publish";
import { draftInput } from "../draft-input";

/** Save the post form, then publish it: now, or at the time given (scheduled or back-dated). */
export const POST = contentItemAction("news", "published", async (input) => {
  const { signedIn, artistId, itemId, field } = input;
  const typed = field("goLiveAt").trim();
  const goLiveAt = typed ? parseSiteDateTime(typed) : null;
  if (typed && !goLiveAt) throw new WorkspaceError("go-live-invalid", "goLiveAt");
  await saveNewsDraft(getDb(), signedIn.staff, artistId, itemId, draftInput(field));
  await publishNewsPost(getDb(), signedIn.staff, artistId, itemId, { goLiveAt });
  return postOnPublish(input, "news");
});
