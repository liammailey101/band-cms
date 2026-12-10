import { NextResponse } from "next/server";

/** "https://undertones.bandcms.com", from the request's host (the proxy has already checked it). */
export function requestOrigin(requestHeaders: Headers) {
  const host = requestHeaders.get("host") ?? "";
  const proto =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (process.env.NODE_ENV === "production" ? "https" : "http");
  return `${proto}://${host}`;
}

/** A 303 redirect to a path on the same host, as answers to posted forms. */
export function seeOther(location: string) {
  return new NextResponse(null, { status: 303, headers: { location } });
}

/**
 * True when a form was posted from another site. Browsers send Origin on
 * form posts; refusing a foreign one stops other sites signing a visitor in
 * or out behind their back.
 */
export function isCrossSitePost(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin === "null") return origin === "null";
  return new URL(origin).host !== request.headers.get("host");
}
