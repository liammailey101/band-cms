import { getDb } from "@/db/client";
import { addComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/**
 * Add a Component from the library to the end of the Page's Draft, or, with
 * `parent` and `slot`, to the end of that slot of a layout Component. Then
 * show the builder at the new Component.
 */
export const POST = pageAction(async ({ signedIn, pageId, field }) => {
  const parent = field("parent");
  const into = parent ? { parent, slot: Number(field("slot") || "0") } : null;
  const id = await addComponent(getDb(), signedIn.staff, pageId, field("type"), { into });
  return `/pages/${encodeURIComponent(pageId)}#c-${id}`;
});
