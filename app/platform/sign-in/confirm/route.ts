import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther, setPlatformSessionCookie } from "@/platform/request-context";
import { redeemPlatformSignInLink } from "@/platform/sign-in";

/** Use an emailed link: start the sign-in, then ask for the second step. */
export async function POST(request: Request) {
  return withRequestLog("platform.sign_in.confirm", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData().catch(() => new FormData());
    const started = await redeemPlatformSignInLink(getDb(), { token: String(form.get("token") ?? "") });
    if (!started) return seeOther("/sign-in?failed=1");
    const response = seeOther("/sign-in/second-step");
    setPlatformSessionCookie(response, request, { token: started.sessionToken, expiresAt: started.expiresAt });
    return response;
  });
}
