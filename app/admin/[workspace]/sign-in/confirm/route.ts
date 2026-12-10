import { withRequestLog } from "@/observability/request-log";
import { adminPath, isCrossSitePost, seeOther, setSessionCookie } from "@/admin/request-context";
import { redeemSignInLink } from "@/admin/sign-in";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Use a sign-in link: start a session for this Workspace and go to its admin home. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.sign_in.confirm", request, { workspaceSlug }, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const form = await request.formData();
    const token = String(form.get("token") ?? "");

    const session = await redeemSignInLink(getDb(), { workspaceSlug, token });
    if (!session) return seeOther(adminPath(workspaceSlug, "/sign-in?failed=1"));

    const response = seeOther(adminPath(workspaceSlug));
    setSessionCookie(response, request, {
      workspaceSlug,
      token: session.sessionToken,
      expiresAt: session.expiresAt,
    });
    return response;
  });
}
