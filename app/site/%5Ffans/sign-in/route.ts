import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { siteOfRequest } from "@/fans/fan-request";
import { isEmailAddress, requestFanSignInLink, withFanNotice } from "@/fans/fan-sign-in";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, requestOrigin, seeOther } from "@/routing/http";

/** The Fan club form: email a sign-in link, then show the same message whoever asked. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.sign_in", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const email = String(form.get("email") ?? "");
    const returnPath = String(form.get("returnPath") ?? "/");
    if (!isEmailAddress(email)) return seeOther(withFanNotice(returnPath, "invalid"));
    await requestFanSignInLink(getDb(), devMailer(), {
      site: { id: site.id, artistId: site.artistId },
      siteOrigin: requestOrigin(request.headers),
      email,
      optIn: form.get("optIn") === "1",
      returnPath,
    });
    return seeOther(withFanNotice(returnPath, "sent"));
  });
}
