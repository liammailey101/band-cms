import { getDb, type Db } from "../db/client";
import { isLiveYouTubeVideo } from "../content/video-picks";
import { isVideoRef } from "../content/video-links";
import { youtubeThumbnail, type Fetcher } from "../media/video-thumbnail";
import { log } from "../observability/log";
import { platformDomain } from "../routing/platform-domain";
import { resolveSiteByHost } from "./resolve-site";

const notFound = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });

/**
 * A YouTube video's poster, trimmed (src/media/video-thumbnail.ts). Only for
 * videos in the Site's Artist's published Video galleries, so the Site never
 * fetches images for anyone else. Cached for a week: a video's still rarely
 * changes.
 */
export async function videoThumbnailResponse(request: Request, id: string, deps: { db?: Db; fetcher?: Fetcher; platform?: string } = {}) {
  const db = deps.db ?? getDb();
  const site = await resolveSiteByHost(db, request.headers.get("host") ?? "", deps.platform ?? platformDomain());
  if (!site || !isVideoRef("youtube", id) || !(await isLiveYouTubeVideo(db, site.artistId, id))) {
    log.info("site.video_thumbnail.not_found", { siteId: site?.id ?? null, videoId: id.slice(0, 20) });
    return notFound();
  }
  let bytes: Uint8Array | null;
  try {
    bytes = await youtubeThumbnail(id, deps.fetcher);
  } catch (error) {
    log.warn("site.video_thumbnail.fetch_failed", { siteId: site.id, videoId: id, error: error instanceof Error ? error.message : String(error) });
    return blankPoster("public, max-age=300");
  }
  if (!bytes) {
    log.info("site.video_thumbnail.none_on_youtube", { siteId: site.id, videoId: id });
    return blankPoster("public, max-age=86400");
  }
  return image(bytes, "image/jpeg", "public, max-age=604800");
}

/** A transparent pixel, so a poster without a still shows its own background and play mark, not a broken image. */
const BLANK_PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** The blank poster, cached briefly when YouTube failed (it may answer next time), for a day when it has no still. */
function blankPoster(cache: string) {
  return image(BLANK_PNG, "image/png", cache);
}

function image(bytes: Uint8Array, contentType: string, cache: string) {
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": contentType, "content-length": String(bytes.length), "cache-control": cache, "x-content-type-options": "nosniff" },
  });
}
