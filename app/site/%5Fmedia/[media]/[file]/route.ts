import { getDb } from "@/db/client";
import { readMediaFile } from "@/media/media";
import { asksForCurrentVersion, mediaResponse } from "@/media/serve";
import { log } from "@/observability/log";
import { platformDomain } from "@/routing/platform-domain";
import { resolveSiteByHost } from "@/sites/resolve-site";

type Context = { params: Promise<{ media: string; file: string }> };

/** A media file of the Site's own Artist, at `/_media/<id>/<file>` on the Site. */
export async function GET(request: Request, { params }: Context) {
  const { media, file } = await params;
  const db = getDb();
  const site = await resolveSiteByHost(db, request.headers.get("host") ?? "", platformDomain());
  const found = site ? await readMediaFile(db, site.artistId, media, file) : null;
  if (!found) {
    log.info("site.media.not_found", { siteId: site?.id ?? null, mediaId: media });
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  return mediaResponse(request, found, { cache: asksForCurrentVersion(request, found.item) ? "immutable" : "olderVersion" });
}
