import { getDb } from "@/db/client";
import { pageAction } from "@/page-builder/page-routes";
import { undoLayout } from "@/wireframes/page-layouts";

/** Put back the layout the Page had before its last Try another layout (#299). */
export const POST = pageAction(async ({ signedIn, pageId }) => {
  await undoLayout(getDb(), signedIn.staff, pageId);
  return `/pages/${encodeURIComponent(pageId)}?tab=page&layout=undone#layout-title`;
});
