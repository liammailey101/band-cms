import { NextResponse } from "next/server";
import { adminPath, setViewAsCookie } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { redeemViewAs } from "@/platform/view-as";

type Context = { params: Promise<{ workspace: string }> };

/** The hand-over link from the Platform admin (ADR 0013): its one-time token becomes the View as cookie, then on to the Workspace's home. */
export async function GET(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  return withRequestLog("admin.view_as.handover", request, { workspaceSlug }, async () => {
    const token = new URL(request.url).searchParams.get("token") ?? "";
    const view = await redeemViewAs(getDb(), workspaceSlug, token);
    if (!view) return new Response("This View as link has been used or has expired. Start again from the Platform admin.", { status: 410, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
    const response = NextResponse.redirect(new URL(adminPath(workspaceSlug), request.url), 303);
    response.headers.set("cache-control", "no-store");
    // No referrer: the hand-over token stays out of other sites' logs.
    response.headers.set("referrer-policy", "no-referrer");
    setViewAsCookie(response, request, { workspaceSlug, token: view.token, expiresAt: view.expiresAt });
    return response;
  });
}
