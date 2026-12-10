import { headers } from "next/headers";
import { cache } from "react";
import { getDb } from "../db/client";
import { log, runWithLogContext } from "../observability/log";
import { currentRequestId } from "../observability/request-log";
import { loadPreviewByToken } from "../page-builder/page-builder";
import { platformDomain } from "../routing/platform-domain";
import { loadPublishedPage, type PublishedPage } from "./load-page";
import { resolveSiteByHost } from "./resolve-site";

/** Paths under this prefix show a Page's Draft by private link. Page addresses can't contain "_", so none clash. */
export const PREVIEW_PREFIX = "_preview";

export type RequestedPage = { page: PublishedPage; isPreview: boolean };

/**
 * The Page this request asks for, on the Site its host name points at: the
 * published Page at the path, or a Draft at `/_preview/<token>`.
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
      log.info("site.unknown_host", { host, path, durationMs: durationMs() });
      return null;
    }
    return runWithLogContext(
      { workspaceId: site.workspaceId, artistId: site.artistId, siteId: site.id },
      async () => {
        if (segments[0] === PREVIEW_PREFIX) {
          const page = segments.length === 2 ? await loadPreviewByToken(db, site.id, segments[1]) : null;
          log.info(page ? "site.preview.served" : "site.preview.refused", { durationMs: durationMs() });
          return page ? { page, isPreview: true } : null;
        }
        const page = await loadPublishedPage(db, site.id, path);
        log.info(page ? "site.page.served" : "site.page.not_found", { path, durationMs: durationMs() });
        return page ? { page, isPreview: false } : null;
      },
    );
  });
});
