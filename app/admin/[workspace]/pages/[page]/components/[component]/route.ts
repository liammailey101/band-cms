import { getDb } from "@/db/client";
import { updateComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Save one Component's settings, validated against its schema. */
export const POST = pageAction(({ signedIn, pageId, componentId, form }) =>
  updateComponent(getDb(), signedIn.staff, pageId, componentId, form),
);
