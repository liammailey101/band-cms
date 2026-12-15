import { NextResponse } from "next/server";
import { adminOrigin, setViewAsCookie } from "@/admin/request-context";
import { platformOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ workspace: string }> };

/** Where an ended View as lands (timed out, Support access withdrawn, Workspace closed): the cookie goes, and back to the Platform admin. */
export async function GET(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  const response = NextResponse.redirect(`${platformOriginBeside(adminOrigin(request.headers))}/workspaces?view-as=ended`, 303);
  setViewAsCookie(response, request, { workspaceSlug, token: "", expiresAt: new Date(0) });
  return response;
}
