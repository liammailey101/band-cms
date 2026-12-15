import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_ID_HEADER, requestIdFrom } from "@/observability/request-id";
import { getDb } from "@/db/client";
import { internalPath, isAdminHost, isPlatformHost, REQUESTED_PATH_HEADER } from "@/routing/route-request";
import { VIEW_AS_COOKIE } from "@/platform/view-as";
import { adminChangeRefusedResponse, adminClosedResponse, adminRequestIn, siteIsOffline, siteUnavailableResponse, viewAsChangeRefusedResponse, workspaceState } from "@/routing/workspace-availability";
import { platformDomain } from "@/routing/platform-domain";

/**
 * Sends the admin host to `app/admin` and every Site host to `app/site`,
 * turns away what a Suspended or Closed Workspace can't do and any change
 * while Platform staff View as, and
 * gives each request an id that the app's logs carry and the response returns.
 */
export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const url = request.nextUrl.clone();
  const requestedPath = url.pathname;
  url.pathname = internalPath(host, url.pathname, platformDomain());

  // A Suspended or Closed Workspace (#273): its Sites are unavailable and its admin takes no changes but paying and exporting.
  const offline = await offlineResponse(request.method, host, requestedPath, request.headers, request.cookies.has(VIEW_AS_COOKIE));
  if (offline) return offline;

  const requestId = requestIdFrom(request.headers.get(REQUEST_ID_HEADER));
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set(REQUESTED_PATH_HEADER, requestedPath);
  const response = NextResponse.rewrite(url, { request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

async function offlineResponse(method: string, host: string, path: string, headers: Headers, viewingAs: boolean) {
  if (!isAdminHost(host, platformDomain())) {
    if (isPlatformHost(host, platformDomain())) return null;
    return (await siteIsOffline(getDb(), host, platformDomain())) ? siteUnavailableResponse() : null;
  }
  const inWorkspace = adminRequestIn(method, path);
  if (!inWorkspace) return null;
  // Platform staff viewing as an owner (ADR 0013): every change refused, whatever route would take it, but leaving.
  if (viewingAs && !inWorkspace.reads && !inWorkspace.exitsViewAs) return viewAsChangeRefusedResponse(headers);
  const state = await workspaceState(getDb(), inWorkspace.slug);
  if (state === "closed") return inWorkspace.signsOut ? null : adminClosedResponse(headers);
  return state === "suspended" && inWorkspace.changes ? adminChangeRefusedResponse(inWorkspace.slug, headers) : null;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
