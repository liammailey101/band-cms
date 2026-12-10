import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { siteOfRequest } from "@/fans/fan-request";
import { FAN_COOKIE, findSignedInFan, safeReturnPath } from "@/fans/fan-sign-in";
import { FAN_STORY_LIMITS, submitFanStory } from "@/fans/fan-stories";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";

/** The Fan stories form: a signed-in Fan sends a story, with photos, for Staff to approve. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.story", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    // Four photos of 10 MB and the text: anything much bigger is refused before it is read.
    if (Number(request.headers.get("content-length") ?? 0) > FAN_STORY_LIMITS.photos * FAN_STORY_LIMITS.photoBytes + 1024 * 1024) {
      return new Response("Too large", { status: 413 });
    }
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const back = new URL(safeReturnPath(String(form.get("returnPath") ?? "/")), "http://site.invalid");
    const db = getDb();
    const fan = await findSignedInFan(db, { artistId: site.artistId, sessionToken: (await cookies()).get(FAN_COOKIE)?.value ?? "" });
    // Signed out (or another Artist's Fan): the Page shows the sign-in link instead of the form.
    if (!fan) return seeOther(back.pathname + back.search);
    const text = (name: string) => String(form.get(name) ?? "");
    const photos = Array.from({ length: FAN_STORY_LIMITS.photos + 2 }, (_, i) => ({ file: form.get(`photo${i + 1}`), altText: text(`alt${i + 1}`) })).flatMap(
      ({ file, altText }) => (file instanceof File ? [{ file, altText }] : []),
    );
    const result = await submitFanStory(db, {
      site: { id: site.id, artistId: site.artistId },
      fan,
      story: { authorName: text("authorName"), title: text("title"), body: text("body"), gigId: text("gigId"), photos },
    });
    back.searchParams.set("story", result.ok ? "sent" : result.problem);
    return seeOther(back.pathname + back.search);
  });
}
