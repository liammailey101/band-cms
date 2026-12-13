import { siteHasPlus } from "../billing/plus-check";
import { getDb, type Db } from "../db/client";
import type { MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { platformDomain } from "../routing/platform-domain";
import { feedImageOf } from "../social/feed";
import { resolveSiteByHost } from "./resolve-site";

/**
 * A Social feed post's image: the Site's own WebP copy (src/social/feed.ts),
 * only for a post of the Site's Artist, on a Plus Site. A copy never changes (a new post gets
 * a new id), so it is cached for a week.
 */
export async function socialFeedImageResponse(request: Request, postId: string, deps: { db?: Db; storage?: MediaStorage; platform?: string } = {}) {
  const db = deps.db ?? getDb();
  const site = await resolveSiteByHost(db, request.headers.get("host") ?? "", deps.platform ?? platformDomain());
  const bytes = site && (await siteHasPlus(db, site.id)) ? await feedImageOf(db, site.artistId, postId, deps.storage) : null;
  if (!bytes) {
    log.info("site.social_feed.not_found", { siteId: site?.id ?? null });
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  return new Response(Buffer.from(bytes), {
    headers: {
      "content-type": "image/webp",
      "content-length": String(bytes.length),
      "cache-control": "public, max-age=604800",
      "x-content-type-options": "nosniff",
    },
  });
}
