import { cookies } from "next/headers";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { inviteFriend } from "@/fans/fan-invites";
import { siteOfRequest } from "@/fans/fan-request";
import { FAN_COOKIE, findSignedInFan, safeReturnPath } from "@/fans/fan-sign-in";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, requestOrigin, seeOther } from "@/routing/http";

/** The Invite a friend form: a signed-in Fan emails a friend a link to join. */
export async function POST(request: Request) {
  return withRequestLog("site.fan.invite", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const back = new URL(safeReturnPath(String(form.get("returnPath") ?? "/")), "http://site.invalid");
    const db = getDb();
    const fan = await findSignedInFan(db, { artistId: site.artistId, sessionToken: (await cookies()).get(FAN_COOKIE)?.value ?? "" });
    // Signed out (or signed in to another Artist): the Page shows the sign-in link instead of the form.
    if (!fan) return seeOther(back.pathname + back.search);
    const outcome = await inviteFriend(db, devMailer(), {
      site: { id: site.id, artistId: site.artistId },
      siteOrigin: requestOrigin(request.headers),
      fan,
      email: String(form.get("email") ?? ""),
      signUpPath: String(form.get("signUpPath") ?? "/"),
    });
    back.searchParams.set("invite", outcome);
    return seeOther(back.pathname + back.search);
  });
}
