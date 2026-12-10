import { headers } from "next/headers";
import { cache } from "react";
import { getDb } from "../db/client";
import { log, loggablePath, runWithLogContext } from "../observability/log";
import { currentRequestId } from "../observability/request-log";
import { platformDomain } from "../routing/platform-domain";
import { resolveSiteByHost } from "./resolve-site";
import { resolveSitePath, type ResolvedPath } from "./resolve-path";

export { PREVIEW_PREFIX } from "./resolve-path";

export type RequestedPage = ResolvedPath & { siteId: string; artistId: string; workspaceId: string; now: Date };

/**
 * What this request asks for, on the Site its host name points at: a
 * published Page, a page of its lists, a Content item through its Detail
 * layout, or a Draft at `/_preview/<token>` (src/sites/resolve-path.ts).
 */
export const getRequestedPage = cache(async (pathSegments: string[] | undefined): Promise<RequestedPage | null> => {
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
      const { served } = resolved;
      if (served.kind === "preview") log.info("site.preview.served", { pageId: served.pageId, durationMs: durationMs() });
      else if (served.kind === "detail") {
        log.info("site.detail.served", { path, contentType: served.contentType, itemId: served.itemId, durationMs: durationMs() });
      } else log.info("site.page.served", { path, pageNumber: resolved.pageNumber, durationMs: durationMs() });
      return { ...resolved, siteId: site.id, artistId: site.artistId, workspaceId: site.workspaceId, now };
    });
  });
});
