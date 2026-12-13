import { getDb } from "@/db/client";
import { pageAction } from "@/page-builder/page-routes";
import { bookHomeTakeover, cancelHomeTakeover } from "@/sites/home-takeover";

/** Book a Page as a Home takeover between two UK times, or cancel its booking (`cancel`). Live at once, not through the Draft. */
export const POST = pageAction(async ({ signedIn, pageId, field }) => {
  if (field("cancel") === "1") {
    await cancelHomeTakeover(getDb(), signedIn.staff, pageId);
    return `/pages/${encodeURIComponent(pageId)}?tab=page&takeover=cancelled#takeover-title`;
  }
  await bookHomeTakeover(getDb(), signedIn.staff, pageId, { startsAt: field("takeoverStartsAt"), endsAt: field("takeoverEndsAt") });
  return `/pages/${encodeURIComponent(pageId)}?tab=page&takeover=booked#takeover-title`;
});
