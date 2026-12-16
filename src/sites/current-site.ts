import { cookies, headers } from "next/headers";
import { cache } from "react";
import { LOAD_FAILED, loadPageData } from "../components/page-data";
import { pageNumberOutOfRange } from "../components/paging";
import { getDb, type Db } from "../db/client";
import { isPreviewHost } from "../routing/route-request";
import { NO_ID, resolveWizardPreview } from "../wizard/wizard-preview";
import { log, loggablePath, runWithLogContext } from "../observability/log";
import { currentRequestId } from "../observability/request-log";
import { platformDomain } from "../routing/platform-domain";
import { findSignedInFan, FAN_COOKIE } from "../fans/fan-sign-in";
import { CONSENT_COOKIE, parseConsent, type ConsentChoice } from "./consent";
import { resolveSiteByHost } from "./resolve-site";
import { isoSiteDate } from "../content/dates";
import { artistCacheVersion, cacheEntryLife, nextScheduledChange, PageCache, queryKey, WatchedQuery } from "./page-cache";
import { NOT_FOUND_PATH, resolveSitePath, type PathRedirect, type ResolvedPath } from "./resolve-path";

export { PREVIEW_PREFIX } from "./resolve-path";

/**
 * What to render: the resolved address, and each Component's data in Page order. `cacheVersion`:
 * the Artist's change count it was loaded under, for what else the page shows to be cached with it
 * (src/sites/page-cache.ts); null in previews, which are never cached.
 */
export type RequestedPage = ResolvedPath & { siteId: string; artistId: string; data: unknown[]; consent: ConsentChoice | null; cacheVersion: number | null };

/** A live page as every visitor sees it: its address resolved, and the data of each Component that doesn't depend on the visitor. */
type CachedPage = { resolved: ResolvedPath; data: unknown[]; visitorSlots: ReadonlySet<number> };

/** Live pages of every Site this server shows, by Artist change count, address and the query parameters they read (#152). */
const pageCache = new PageCache<CachedPage>(500);
/** Which query parameters each address's Components read, so its pages are keyed by those alone. */
const queryReads = new PageCache<readonly string[] | "all">(500);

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
    // A New Site wizard's previews have a host of their own, with no Site (#295).
    if (isPreviewHost(host, platformDomain())) return wizardPreviewPage(db, segments, search, durationMs);
    const site = await resolveSiteByHost(db, host, platformDomain());
    if (!site) {
      log.info("site.unknown_host", { host, path: loggablePath(path), durationMs: durationMs() });
      return null;
    }
    return runWithLogContext({ workspaceId: site.workspaceId, artistId: site.artistId, siteId: site.id }, async () => {
      const now = new Date();
      const version = await artistCacheVersion(db, site.artistId);
      const consentCookie = parseConsent((await cookies()).get(CONSENT_COOKIE)?.value);
      // What a live page shows depends on these, beyond the visitor's own Fan sign-in; "today" moves Gigs and On this day.
      const addressKey = JSON.stringify([site.id, version, segments, consentCookie, isoSiteDate(now)]);
      const reads = queryReads.get(addressKey, now);
      const cached = reads === undefined ? undefined : pageCache.get(JSON.stringify([addressKey, queryKey(search, reads)]), now);
      const resolved = cached?.resolved ?? (await resolveSitePath(db, site, segments, now));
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
      const consent = resolved.isPreview ? "all" : consentCookie;
      const context = {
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
        query: new WatchedQuery(search),
      };
      let data: unknown[];
      if (cached) {
        // Only what depends on the visitor is loaded again.
        const fresh = await loadPageData(resolved.page, context, undefined, { only: cached.visitorSlots });
        data = cached.data.map((shared, position) => (cached.visitorSlots.has(position) ? fresh[position] : shared));
      } else {
        const visitorSlots = new Set<number>();
        data = await loadPageData(resolved.page, context, undefined, { visitorSlots });
        if (!resolved.isPreview && !data.includes(LOAD_FAILED)) {
          const shared = data.map((slot, position) => (visitorSlots.has(position) ? undefined : slot));
          const read = context.query.read === "all" ? "all" : [...context.query.read].sort();
          const expiresAt = cacheEntryLife(now, await nextScheduledChange(db, site.artistId, now));
          queryReads.set(addressKey, read, expiresAt);
          pageCache.set(JSON.stringify([addressKey, queryKey(search, read)]), { resolved, data: shared, visitorSlots }, expiresAt);
        }
      }
      if (pageNumberOutOfRange(resolved.pageNumber, data)) {
        log.info("site.page.not_found", { path: loggablePath(path), reason: "page-number", durationMs: durationMs() });
        return null;
      }
      const { served } = resolved;
      if (served.kind === "preview") log.info("site.preview.served", { pageId: served.pageId, itemId: served.itemId, durationMs: durationMs() });
      else if (served.kind === "design-preview") log.info("site.design_preview.served", { directionId: served.directionId, durationMs: durationMs() });
      else if (served.kind === "design-drafts") log.info("site.design_drafts.served", { designSessionId: served.sessionId, durationMs: durationMs() });
      else if (served.kind === "detail") {
        log.info("site.detail.served", { path, contentType: served.contentType, itemId: served.itemId, durationMs: durationMs() });
      } else if (served.kind === "legal") log.info("site.legal.served", { document: served.document, durationMs: durationMs() });
      else if (purpose === "not-found") log.info("site.not_found_page.served", { path, durationMs: durationMs() });
      else log.info("site.page.served", { path, pageNumber: resolved.pageNumber, durationMs: durationMs() });
      return { ...resolved, siteId: site.id, artistId: site.artistId, data, consent, cacheVersion: resolved.isPreview ? null : version };
    });
  });
});

/** A New Site wizard's direction previewed (src/wizard/wizard-preview.ts), as a signed-out visitor who allows players sees it. */
async function wizardPreviewPage(db: Db, segments: string[], search: string, durationMs: () => number): Promise<RequestedPage | null> {
  const now = new Date();
  const preview = await resolveWizardPreview(db, segments, now);
  if (!preview) {
    log.info("site.preview.refused", { reason: "wizard", durationMs: durationMs() });
    return null;
  }
  const { resolved, artistId, workspaceId, artistName } = preview;
  return runWithLogContext({ workspaceId, artistId }, async () => {
    const context = {
      consent: "all" as const,
      isPreview: true,
      fan: null,
      db,
      artistId,
      siteId: NO_ID,
      basePath: resolved.basePath,
      pageNumber: resolved.pageNumber,
      now,
      detail: resolved.detail,
      detailPatterns: resolved.detailPatterns,
      taggedDetailPatterns: resolved.taggedDetailPatterns,
      shown: { address: resolved.hooks.page, title: resolved.page.title },
      query: new WatchedQuery(search),
      previewArtist: { name: artistName, photos: resolved.media ?? [] },
    };
    const data = await loadPageData(resolved.page, context);
    if (pageNumberOutOfRange(resolved.pageNumber, data)) return null;
    if (resolved.served.kind === "wizard-preview") log.info("site.wizard_preview.served", { directionId: resolved.served.directionId, durationMs: durationMs() });
    return { ...resolved, siteId: NO_ID, artistId, data, consent: "all", cacheVersion: null };
  });
}

/** The Site's own Page not found, if it has a live one (app/site/[[...path]]/not-found.tsx shows it, and its title is the 404's). */
export async function siteNotFoundPage() {
  const requested = await getRequestedPage(NOT_FOUND_PATH.slice(1).split("/"), "", "not-found");
  return requested && !("redirect" in requested) && !requested.isPreview ? requested : null;
}
