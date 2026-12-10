import { getDb } from "@/db/client";
import { discardDraft } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Throw away the Page's unpublished changes. */
export const POST = pageAction(async ({ signedIn, pageId }) => {
  await discardDraft(getDb(), signedIn.staff, pageId);
  return `/pages/${encodeURIComponent(pageId)}?discarded=1`;
});
