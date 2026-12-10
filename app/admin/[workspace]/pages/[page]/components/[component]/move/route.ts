import { getDb } from "@/db/client";
import { moveComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Move a Component one place up or down (`direction`), or to a place counted from 0 (`position`, from dragging). */
export const POST = pageAction(({ signedIn, pageId, componentId, field }) => {
  const position = field("position");
  const to = /^\d+$/.test(position) ? Number(position) : field("direction") === "up" ? "up" : "down";
  return moveComponent(getDb(), signedIn.staff, pageId, componentId, to);
});
