import { getDb } from "@/db/client";
import { publishPage } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Make the Page's Draft live. */
export const POST = pageAction(async ({ signedIn, pageId }) => {
  await publishPage(getDb(), signedIn.staff, pageId);
  return `/pages/${encodeURIComponent(pageId)}?published=1`;
});
