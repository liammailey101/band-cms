import { getDb } from "@/db/client";
import { updateComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Save one Component's settings, validated against its schema; the builder then says it was saved. */
export const POST = pageAction(async ({ signedIn, pageId, componentId, form }) => {
  await updateComponent(getDb(), signedIn.staff, pageId, componentId, form);
  const id = encodeURIComponent(componentId);
  return `/pages/${encodeURIComponent(pageId)}?component=${id}&saved=1#settings-title`;
});
