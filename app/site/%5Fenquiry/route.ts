import { clientIp } from "@/security/client-ip";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { safeReturnPath } from "@/fans/fan-sign-in";
import { siteOfRequest } from "@/fans/fan-request";
import { ENQUIRY_FORM_NAMES, submitEnquiry, type SubmitResult } from "@/forms/enquiries";
import { withRequestLog } from "@/observability/request-log";
import { ADMIN_LABEL } from "@/routing/route-request";
import { isCrossSitePost, requestOrigin, seeOther } from "@/routing/http";
import { platformDomain } from "@/routing/platform-domain";

/** The page the visitor came from, with how their enquiry went and which form sent it. */
function backWith(path: string, result: SubmitResult) {
  const url = new URL(safeReturnPath(path), "http://site.invalid");
  // safeReturnPath has already normalised the path, so setting the query can't reshape it.
  url.searchParams.set("enquiry", result.outcome);
  if (result.componentId) url.searchParams.set("form", result.componentId);
  return url.pathname + url.search;
}

/** The admin's address on the same scheme and port as this Site, for the link in the email. */
function adminOriginFor(request: Request) {
  const url = new URL(requestOrigin(request.headers));
  url.hostname = `${ADMIN_LABEL}.${platformDomain()}`;
  return url.origin;
}

/** Take an enquiry from an Enquiry form Component on this Site, then go back to the page it was on. */
export async function POST(request: Request) {
  return withRequestLog("site.enquiry", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const site = await siteOfRequest(request);
    if (!site) return new Response("Not found", { status: 404 });
    const form = await request.formData();
    const result = await submitEnquiry(getDb(), devMailer(), { site, form, sender: clientIp(request.headers), adminOrigin: adminOriginFor(request) });
    return seeOther(backWith(String(form.get(ENQUIRY_FORM_NAMES.returnPath) ?? "/"), result));
  });
}
