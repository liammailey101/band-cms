import { NextResponse, type NextRequest } from "next/server";
import { internalPath } from "@/routing/route-request";
import { platformDomain } from "@/routing/platform-domain";

/** Sends the admin host to `app/admin` and every Site host to `app/site`. */
export function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  const url = request.nextUrl.clone();
  url.pathname = internalPath(host, url.pathname, platformDomain());
  return NextResponse.rewrite(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
