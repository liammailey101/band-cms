import { getDb } from "@/db/client";
import { setFanCookie, siteOfRequest } from "@/fans/fan-request";
import { FAN_VERIFY_PATH, redeemFanSignInLink, withFanNotice } from "@/fans/fan-sign-in";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";

/** Use a Fan's emailed link: join or sign in, then go back to the Page they came from. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.confirm", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const session = await redeemFanSignInLink(getDb(), { site: { id: site.id, artistId: site.artistId }, token: String(form.get("token") ?? "") });
    if (!session) return seeOther(`${FAN_VERIFY_PATH}?failed=1`);
    const response = seeOther(withFanNotice(session.returnPath, "signed-in"));
    setFanCookie(response, request, { token: session.sessionToken, expiresAt: session.expiresAt });
    return response;
  });
}
