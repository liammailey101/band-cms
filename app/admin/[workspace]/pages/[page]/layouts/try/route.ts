import { getDb } from "@/db/client";
import { pageAction } from "@/page-builder/page-routes";
import { tryAnotherLayout } from "@/wireframes/page-layouts";

/** Switch the Page's Draft to another Page wireframe of its kind (#299). Free. */
export const POST = pageAction(async ({ signedIn, pageId, field }) => {
  await tryAnotherLayout(getDb(), signedIn.staff, pageId, field("wireframe"));
  return `/pages/${encodeURIComponent(pageId)}?tab=page&layout=changed#layout-title`;
});
