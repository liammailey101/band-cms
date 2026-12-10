import { getDb } from "@/db/client";
import { siteOfRequest } from "@/fans/fan-request";
import { readFanStoryPhoto } from "@/fans/fan-stories";
import { log } from "@/observability/log";
import { imageResponse } from "@/media/serve";

type Context = { params: Promise<{ photo: string; file: string }> };

/** A photo of one of the Site's Artist's approved Fan stories, at `/_fans/stories/<id>/w640.webp`. */
export async function GET(request: Request, { params }: Context) {
  const { photo, file } = await params;
  const site = await siteOfRequest(request);
  const bytes = site ? await readFanStoryPhoto(getDb(), site.artistId, photo, file, { approvedOnly: true }) : null;
  if (!bytes) {
    log.info("site.fan_story_photo.not_found", { siteId: site?.id ?? null, photoId: photo });
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }
  // Not cached in shared caches: Staff can take a story down at any time.
  return imageResponse(bytes, { cache: "private" });
}
