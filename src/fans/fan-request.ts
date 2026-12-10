import { NextResponse } from "next/server";
import { getDb } from "../db/client";
import { requestOrigin } from "../routing/http";
import { platformDomain } from "../routing/platform-domain";
import { resolveSiteByHost } from "../sites/resolve-site";
import { FAN_COOKIE } from "./fan-sign-in";

/** The Site this request's host name points at, for the Fan club routes. */
export async function siteOfRequest(request: Request) {
  return resolveSiteByHost(getDb(), request.headers.get("host") ?? "", platformDomain());
}

/** Keep a Fan's session to this Site's own address: each Site of the Artist signs in separately, to the same Fan account. */
export function setFanCookie(response: NextResponse, request: Request, session: { token: string; expiresAt: Date }) {
  response.cookies.set(FAN_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: requestOrigin(request.headers).startsWith("https:"),
    path: "/",
    expires: session.expiresAt,
  });
}

export function clearFanCookie(response: NextResponse, request: Request) {
  setFanCookie(response, request, { token: "", expiresAt: new Date(0) });
}
