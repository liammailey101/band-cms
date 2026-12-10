import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { siteOfRequest } from "@/fans/fan-request";
import { FAN_COOKIE, findSignedInFan, safeReturnPath } from "@/fans/fan-sign-in";
import { FAN_STORY_LIMITS, photoFieldNames, submitFanStory } from "@/fans/fan-stories";
import { log } from "@/observability/log";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";

/** The Fan stories form: a signed-in Fan sends a story, with photos, for Staff to approve. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.story", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    // Four photos of 10 MB and the text: anything much bigger, or of unstated size, is refused before it is read.
    const length = request.headers.get("content-length");
    if (length === null) return new Response("Length required", { status: 411 });
    if (Number(length) > FAN_STORY_LIMITS.photos * FAN_STORY_LIMITS.photoBytes + 1024 * 1024) return new Response("Too large", { status: 413 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const back = new URL(safeReturnPath(String(form.get("returnPath") ?? "/")), "http://site.invalid");
    const db = getDb();
    const fan = await findSignedInFan(db, { artistId: site.artistId, sessionToken: (await cookies()).get(FAN_COOKIE)?.value ?? "" });
    // Signed out (or another Artist's Fan): the Page shows the sign-in link instead of the form.
    if (!fan) {
      log.info("fan.story.refused", { artistId: site.artistId, siteId: site.id, fanId: null, problem: "signed-out", photo: null });
      return seeOther(back.pathname + back.search);
    }
    const text = (name: string) => String(form.get(name) ?? "");
    // Slots past the form's four are read too, so too many photos is refused rather than quietly dropped.
    const photos = Array.from({ length: FAN_STORY_LIMITS.photos + 2 }, (_, i) => {
      const names = photoFieldNames(i + 1);
      const file = form.get(names.file);
      return { file: file instanceof File ? file : new File([], ""), altText: text(names.alt) };
    });
    while (photos.length > FAN_STORY_LIMITS.photos && photos[photos.length - 1].file.size === 0) photos.pop();
    const result = await submitFanStory(db, {
      site: { id: site.id, artistId: site.artistId },
      fan,
      story: { authorName: text("authorName"), title: text("title"), body: text("body"), gigId: text("gigId"), photos },
    });
    back.searchParams.set("story", result.ok ? "sent" : result.problem);
    if (!result.ok && result.photo) back.searchParams.set("photo", String(result.photo));
    return seeOther(back.pathname + back.search);
  });
}
