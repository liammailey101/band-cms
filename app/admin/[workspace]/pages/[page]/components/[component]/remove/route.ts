import { getDb } from "@/db/client";
import { removeComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

export const POST = pageAction(async ({ signedIn, pageId, componentId }) => {
  await removeComponent(getDb(), signedIn.staff, pageId, componentId);
  return `/pages/${encodeURIComponent(pageId)}?removed=1`;
});
