import { headers } from "next/headers";
import { after } from "next/server";
import { getDb } from "../db/client";
import { log } from "../observability/log";
import { clientIp } from "../security/client-ip";
import { isPersonViewing, recordPageView } from "./counting";
import { siteHasPlus } from "../billing/plus-check";
import { socialSource } from "./actions";

/**
 * Count a Site page as it is served (Site analytics, #189): a person's browser (not a bot or a
 * prefetch) opening a live page of a Plus Site. Staff previews and pages not found are never counted.
 * A visit from a Social post's link (`?bc_social=`) is also counted against that post and network.
 * The count is written after the response is sent, so it never slows the page or breaks it.
 */
export async function countPageView(page: { siteId: string; isPreview: boolean }, path: string, search = "") {
  if (page.isPreview) return;
  const request = await headers();
  if (!isPersonViewing(request)) return;
  const now = new Date();
  const view = {
    siteId: page.siteId,
    path,
    ip: clientIp(request),
    userAgent: request.get("user-agent") ?? "",
    referrer: request.get("referer"),
    host: request.get("host") ?? "",
    social: socialSource(search),
  };
  after(async () => {
    try {
      const db = getDb();
      if (await siteHasPlus(db, view.siteId)) await recordPageView(db, view, now);
    } catch (error) {
      log.error("analytics.count_failed", error, { siteId: view.siteId });
    }
  });
}
