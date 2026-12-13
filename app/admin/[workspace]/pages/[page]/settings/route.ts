import { getDb } from "@/db/client";
import { updatePageSettings } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";

/** Save a Page's title, address, search and Site frame settings to its Draft. */
export const POST = pageAction(async ({ signedIn, pageId, field }) => {
  await updatePageSettings(getDb(), signedIn.staff, pageId, {
    title: field("title"),
    slug: field("slug"),
    seoTitle: field("seoTitle"),
    seoDescription: field("seoDescription"),
    hideFromSearch: field("hideFromSearch") === "on",
    hideFrame: field("hideFrame") === "on",
  });
  return `/pages/${encodeURIComponent(pageId)}?tab=page&saved=1#settings-title`;
});
