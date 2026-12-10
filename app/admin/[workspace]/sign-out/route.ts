import { withRequestLog } from "@/observability/request-log";
import {
  adminPath,
  clearSessionCookie,
  isCrossSitePost,
  seeOther,
  sessionTokenFromCookie,
} from "@/admin/request-context";
import { endSession } from "@/admin/sign-in";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Sign out of this Workspace only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.sign_out", request, { workspaceSlug }, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    await endSession(getDb(), await sessionTokenFromCookie());

    const response = seeOther(adminPath(workspaceSlug, "/sign-in"));
    clearSessionCookie(response, request, workspaceSlug);
    return response;
  });
}
