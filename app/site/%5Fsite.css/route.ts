import { getDb } from "@/db/client";
import { runWithLogContext } from "@/observability/log";
import { currentRequestId } from "@/observability/request-log";
import { platformDomain } from "@/routing/platform-domain";
import { resolveSiteByHost } from "@/sites/resolve-site";
import { liveSiteStylesheet } from "@/sites/site-stylesheet";

/**
 * The Site's live stylesheet, at `/_site.css?h=<hash>` on the Site (#149). Asked for by the hash it
 * has now, browsers may keep it for a year; under any other hash (a page from before a change) it is
 * today's CSS, checked again each time.
 */
export async function GET(request: Request) {
  const db = getDb();
  const site = await resolveSiteByHost(db, request.headers.get("host") ?? "", platformDomain());
  if (!site) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  // Building the CSS can log (theme.custom_css_skipped), so it runs with the Site's tags.
  const context = { requestId: await currentRequestId(), workspaceId: site.workspaceId, artistId: site.artistId, siteId: site.id };
  const { css, hash } = await runWithLogContext(context, () => liveSiteStylesheet(db, site.id));
  const current = new URL(request.url).searchParams.get("h") === hash;
  return new Response(css, {
    headers: {
      "content-type": "text/css; charset=utf-8",
      "cache-control": current ? "public, max-age=31536000, immutable" : "no-cache",
      "x-content-type-options": "nosniff",
    },
  });
}
