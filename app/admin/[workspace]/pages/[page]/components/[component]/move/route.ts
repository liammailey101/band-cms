import { getDb } from "@/db/client";
import { moveComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

export const POST = pageAction(({ signedIn, pageId, componentId, field }) =>
  moveComponent(getDb(), signedIn.staff, pageId, componentId, field("direction") === "up" ? "up" : "down"),
);
