import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { clearPlatformSessionCookie, isCrossSitePost, platformSessionToken, seeOther } from "@/platform/request-context";
import { endPlatformSession } from "@/platform/sign-in";

/** Sign out of the Platform admin. */
export async function POST(request: Request) {
  return withRequestLog("platform.sign_out", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    await endPlatformSession(getDb(), await platformSessionToken());
    const response = seeOther("/sign-in");
    clearPlatformSessionCookie(response, request);
    return response;
  });
}
