import { NextResponse, type NextRequest } from "next/server";
import { REQUEST_ID_HEADER, requestIdFrom } from "@/observability/request-id";
import { internalPath, REQUESTED_PATH_HEADER } from "@/routing/route-request";
import { platformDomain } from "@/routing/platform-domain";

/**
 * Sends the admin host to `app/admin` and every Site host to `app/site`, and
 * gives each request an id that the app's logs carry and the response returns.
 */
export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const url = request.nextUrl.clone();
  const requestedPath = url.pathname;
  url.pathname = internalPath(host, url.pathname, platformDomain());

  const requestId = requestIdFrom(request.headers.get(REQUEST_ID_HEADER));
  const headers = new Headers(request.headers);
  headers.set(REQUEST_ID_HEADER, requestId);
  headers.set(REQUESTED_PATH_HEADER, requestedPath);
  const response = NextResponse.rewrite(url, { request: { headers } });
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
