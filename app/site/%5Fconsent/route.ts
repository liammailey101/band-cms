import { safeReturnPath } from "@/fans/fan-sign-in";
import { siteOfRequest } from "@/fans/fan-request";
import { log } from "@/observability/log";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";
import { parseConsent, setConsentCookie } from "@/sites/consent";

/** Remember a visitor's cookie choice on this Site, from the cookie banner, a player's placeholder or the cookie page, and go back. */
export async function POST(request: Request) {
  return withRequestLog("site.consent", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const choice = parseConsent(String(form.get("choice") ?? ""));
    if (!choice) return new Response("Choose all or essential cookies.", { status: 400 });
    const back = safeReturnPath(String(form.get("returnPath") ?? "/"));
    log.info("site.consent.chosen", { siteId: site.id, artistId: site.artistId, choice });
    const response = seeOther(back);
    setConsentCookie(response, request, choice);
    return response;
  });
}
