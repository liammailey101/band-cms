import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { clearFanCookie } from "@/fans/fan-request";
import { endFanSession, FAN_COOKIE, withFanNotice } from "@/fans/fan-sign-in";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";

/** Sign a Fan out of the Fan club on this Site. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.sign_out", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData();
    await endFanSession(getDb(), (await cookies()).get(FAN_COOKIE)?.value ?? "");
    const response = seeOther(withFanNotice(String(form.get("returnPath") ?? "/"), "signed-out"));
    clearFanCookie(response, request);
    return response;
  });
}
