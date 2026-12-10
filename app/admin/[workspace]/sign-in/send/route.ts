import { adminOrigin, adminPath, isCrossSitePost, seeOther } from "@/admin/request-context";
import { requestSignInLink } from "@/admin/sign-in";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { withRequestLog } from "@/observability/request-log";

type Context = { params: Promise<{ workspace: string }> };

/** Sign-in form submission: email a link, then show the same message whoever asked. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.sign_in.send", request, { workspaceSlug }, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData();
    const email = String(form.get("email") ?? "");

    if (email) {
      await requestSignInLink(getDb(), devMailer(), {
        workspaceSlug,
        email,
        adminOrigin: adminOrigin(request.headers),
      });
    }
    return seeOther(adminPath(workspaceSlug, "/sign-in?sent=1"));
  });
}
