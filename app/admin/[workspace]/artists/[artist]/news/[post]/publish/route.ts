import { WorkspaceError } from "@/admin/workspace-error";
import { parseSiteDateTime } from "@/content/dates";
import { publishNewsPost, saveNewsDraft } from "@/content/news";
import { getDb } from "@/db/client";
import { newsPostAction } from "../../news-routes";
import { draftInput } from "../draft-input";

/** Save the post form, then publish it: now, or at the time given (scheduled or back-dated). */
export const POST = newsPostAction("published", async ({ signedIn, artistId, postId, field }) => {
  const typed = field("goLiveAt").trim();
  const goLiveAt = typed ? parseSiteDateTime(typed) : null;
  if (typed && !goLiveAt) throw new WorkspaceError("go-live-invalid", "goLiveAt");
  await saveNewsDraft(getDb(), signedIn.staff, artistId, postId, draftInput(field));
  await publishNewsPost(getDb(), signedIn.staff, artistId, postId, { goLiveAt });
});
