import { cookies, headers } from "next/headers";
import { cache } from "react";
import { loadPageData } from "../components/page-data";
import { pageNumberOutOfRange } from "../components/paging";
import { getDb } from "../db/client";
import { log, loggablePath, runWithLogContext } from "../observability/log";
import { currentRequestId } from "../observability/request-log";
import { platformDomain } from "../routing/platform-domain";
import { findSignedInFan, FAN_COOKIE } from "../fans/fan-sign-in";
import { CONSENT_COOKIE, parseConsent, type ConsentChoice } from "./consent";
import { resolveSiteByHost } from "./resolve-site";
import { NOT_FOUND_PATH, resolveSitePath, type PathRedirect, type ResolvedPath } from "./resolve-path";

export { PREVIEW_PREFIX } from "./resolve-path";

/** What to render: the resolved address, and each Component's data in Page order. */
export type RequestedPage = ResolvedPath & { siteId: string; artistId: string; data: unknown[]; consent: ConsentChoice | null };

/**
 * What this request asks for, on the Site its host name points at: a
 * published Page, a page of its lists, a Content item through its Detail
 * layout, or a Draft at `/_preview/<token>` (src/sites/resolve-path.ts),
 * with its Components' data loaded. A page number past every list's end is
 * not found. `purpose` "not-found" asks for the Site's own Page not found,
 * shown for another address (logged as such).
 */
export const getRequestedPage = cache(async (pathSegments: string[] | undefined, search = "", purpose: "page" | "not-found" = "page"): Promise<RequestedPage | PathRedirect | null> => {
  const host = (await headers()).get("host") ?? "";
  const segments = pathSegments ?? [];
  const path = "/" + segments.join("/");
  const started = performance.now();
  const durationMs = () => Math.round(performance.now() - started);

  return runWithLogContext({ requestId: await currentRequestId() }, async () => {
    const db = getDb();
    const site = await resolveSiteByHost(db, host, platformDomain());
    if (!site) {
      log.info("site.unknown_host", { host, path: loggablePath(path), durationMs: durationMs() });
      return null;
    }
    return runWithLogContext({ workspaceId: site.workspaceId, artistId: site.artistId, siteId: site.id }, async () => {
      const now = new Date();
      const resolved = await resolveSitePath(db, site, segments, now);
      if ("refused" in resolved) {
        if (resolved.refused === "preview") log.info("site.preview.refused", { reason: resolved.reason, durationMs: durationMs() });
        else log.info("site.page.not_found", { path: loggablePath(path), durationMs: durationMs() });
        return null;
      }
      if ("redirect" in resolved) {
        log.info("site.old_address.redirected", { path: loggablePath(path), to: loggablePath(resolved.redirect), durationMs: durationMs() });
        return resolved;
      }
      // Previews show the Page as a signed-out visitor sees it.
      const fanToken = resolved.isPreview ? "" : ((await cookies()).get(FAN_COOKIE)?.value ?? "");
      const fan = fanToken ? await findSignedInFan(db, { artistId: site.artistId, sessionToken: fanToken, now }) : null;
      // Previews show players, so Designers see the Page as it will be once visitors allow cookies.
      const consent = resolved.isPreview ? "all" : parseConsent((await cookies()).get(CONSENT_COOKIE)?.value);
      const data = await loadPageData(resolved.page, {
        consent,
        isPreview: resolved.isPreview,
        fan: fan ? { id: fan.id, email: fan.email, memberNumber: fan.memberNumber, joinedAt: fan.joinedAt } : null,
        db,
        artistId: site.artistId,
        siteId: site.id,
        basePath: resolved.basePath,
        pageNumber: resolved.pageNumber,
        now,
        detail: resolved.detail,
        detailPatterns: resolved.detailPatterns,
        taggedDetailPatterns: resolved.taggedDetailPatterns,
        shown: { address: resolved.hooks.page, title: resolved.page.title },
        query: new URLSearchParams(search),
      });
      if (pageNumberOutOfRange(resolved.pageNumber, data)) {
        log.info("site.page.not_found", { path: loggablePath(path), reason: "page-number", durationMs: durationMs() });
        return null;
      }
      const { served } = resolved;
      if (served.kind === "preview") log.info("site.preview.served", { pageId: served.pageId, durationMs: durationMs() });
      else if (served.kind === "detail") {
        log.info("site.detail.served", { path, contentType: served.contentType, itemId: served.itemId, durationMs: durationMs() });
      } else if (served.kind === "legal") log.info("site.legal.served", { document: served.document, durationMs: durationMs() });
      else if (purpose === "not-found") log.info("site.not_found_page.served", { path, durationMs: durationMs() });
      else log.info("site.page.served", { path, pageNumber: resolved.pageNumber, durationMs: durationMs() });
      return { ...resolved, siteId: site.id, artistId: site.artistId, data, consent };
    });
  });
});

/** The Site's own Page not found, if it has a live one (app/site/[[...path]]/not-found.tsx shows it, and its title is the 404's). */
export async function siteNotFoundPage() {
  const requested = await getRequestedPage(NOT_FOUND_PATH.slice(1).split("/"), "", "not-found");
  return requested && !("redirect" in requested) && !requested.isPreview ? requested : null;
}
