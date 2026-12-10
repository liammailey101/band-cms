import { getDb } from "@/db/client";
import { safeReturnPath } from "@/fans/fan-sign-in";
import { siteOfRequest } from "@/fans/fan-request";
import { signUpToMailingList, type SignUpOutcome } from "@/mailing/mailing-lists";
import { log } from "@/observability/log";
import { withRequestLog } from "@/observability/request-log";
import { isCrossSitePost, seeOther } from "@/routing/http";

/** The page the visitor came from, with how their sign-up went. */
function backWith(path: string, outcome: SignUpOutcome) {
  const url = new URL(safeReturnPath(path), "http://site.invalid");
  // safeReturnPath has already normalised the path, so setting the query can't reshape it.
  url.searchParams.set("mailing", outcome);
  return url.pathname + url.search;
}

/** Sign a visitor up to the Artist's mailing list, from a Mailing list sign-up Component, and go back. */
export async function POST(request: Request) {
  return withRequestLog("site.mailing_list", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const returnPath = String(form.get("returnPath") ?? "/");
    if (String(form.get("bc_leave_empty") ?? "") !== "") {
      // The hidden box was filled in: a bot. Look like success, send nothing.
      log.info("mailing_list.signup_ignored", { siteId: site.id, artistId: site.artistId, reason: "honeypot" });
      return seeOther(backWith(returnPath, "sent"));
    }
    const outcome = await signUpToMailingList(getDb(), site, String(form.get("email") ?? ""));
    return seeOther(backWith(returnPath, outcome));
  });
}
