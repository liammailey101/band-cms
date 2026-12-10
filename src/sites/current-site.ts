import { headers } from "next/headers";
import { cache } from "react";
import { getDb } from "../db/client";
import { log, runWithLogContext } from "../observability/log";
import { REQUEST_ID_HEADER } from "../observability/request-id";
import { platformDomain } from "../routing/platform-domain";
import { loadPublishedPage } from "./load-page";
import { resolveSiteByHost } from "./resolve-site";

/** The published Page this request asks for, on the Site its host name points at. */
export const getRequestedPage = cache(async (pathSegments: string[] | undefined) => {
  const requestHeaders = await headers();
  const host = requestHeaders.get("host") ?? "";
  const path = "/" + (pathSegments ?? []).join("/");
  const started = performance.now();
  const durationMs = () => Math.round(performance.now() - started);

  return runWithLogContext({ requestId: requestHeaders.get(REQUEST_ID_HEADER) ?? undefined }, async () => {
    const db = getDb();
    const site = await resolveSiteByHost(db, host, platformDomain());
    if (!site) {
      log.info("site.unknown_host", { host, path, durationMs: durationMs() });
      return null;
    }
    return runWithLogContext(
      { workspaceId: site.workspaceId, artistId: site.artistId, siteId: site.id },
      async () => {
        const page = await loadPublishedPage(db, site.id, path);
        log.info(page ? "site.page.served" : "site.page.not_found", { path, durationMs: durationMs() });
        return page;
      },
    );
  });
});
