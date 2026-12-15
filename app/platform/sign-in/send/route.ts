import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, platformOrigin, seeOther } from "@/platform/request-context";
import { requestPlatformSignInLink } from "@/platform/sign-in";

/** Sign-in form: email a link, then show the same message whoever asked. */
export async function POST(request: Request) {
  return withRequestLog("platform.sign_in.send", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData().catch(() => new FormData());
    const email = String(form.get("email") ?? "");
    if (email) await requestPlatformSignInLink(getDb(), devMailer(), { email, origin: platformOrigin(request.headers) });
    return seeOther("/sign-in?sent=1");
  });
}
