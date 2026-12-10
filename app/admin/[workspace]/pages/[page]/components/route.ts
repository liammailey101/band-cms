import { getDb } from "@/db/client";
import { addComponent } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Add a Component from the library to the end of the Page's Draft. */
export const POST = pageAction(({ signedIn, pageId, field }) => addComponent(getDb(), signedIn.staff, pageId, field("type")));
