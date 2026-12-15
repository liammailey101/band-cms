import { NextResponse } from "next/server";
import { adminOrigin, isCrossSitePost, setViewAsCookie, viewAsTokenFromCookie } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { endViewAs } from "@/platform/view-as";
import { platformOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ workspace: string }> };

/** Exit View as: the token stops working, the cookie goes, and back to the Platform admin. The one change the proxy lets through while viewing. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.view_as.exit", request, { workspaceSlug }, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    await endViewAs(getDb(), await viewAsTokenFromCookie());
    const response = NextResponse.redirect(`${platformOriginBeside(adminOrigin(request.headers))}/workspaces?view-as=exited`, 303);
    setViewAsCookie(response, request, { workspaceSlug, token: "", expiresAt: new Date(0) });
    return response;
  });
}
