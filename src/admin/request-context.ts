import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "../db/client";
import { adminPath } from "./paths";
import { findSignedInStaff, findWorkspaceBySlug } from "./sign-in";

export { adminPath };

/** Name of the admin session cookie. Each Workspace's cookie is scoped to its own path. */
const SESSION_COOKIE = "bandcms_session";

/** "https://admin.bandcms.com", from the request (the proxy has already checked the host). */
export function adminOrigin(requestHeaders: Headers) {
  const host = requestHeaders.get("host") ?? "";
  const proto =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (process.env.NODE_ENV === "production" ? "https" : "http");
  return `${proto}://${host}`;
}

/** A 303 redirect to a path on the admin host. */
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

export async function sessionTokenFromCookie() {
  return (await cookies()).get(SESSION_COOKIE)?.value ?? "";
}

/** Keep the session to its own Workspace's sign-in address. */
export function setSessionCookie(
  response: NextResponse,
  request: Request,
  session: { workspaceSlug: string; token: string; expiresAt: Date },
) {
  response.cookies.set(SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: adminOrigin(request.headers).startsWith("https:"),
    path: adminPath(session.workspaceSlug),
    expires: session.expiresAt,
  });
}

export function clearSessionCookie(response: NextResponse, request: Request, workspaceSlug: string) {
  setSessionCookie(response, request, { workspaceSlug, token: "", expiresAt: new Date(0) });
}

/** The Workspace at this sign-in address; shows not-found when there is none. */
export const requireWorkspace = cache(async (workspaceSlug: string) => {
  const workspace = await findWorkspaceBySlug(getDb(), workspaceSlug);
  if (!workspace) notFound();
  return workspace;
});

/**
 * The signed-in Staff member for this Workspace. Every admin screen calls this
 * first: signed-out visitors are sent to the Workspace's sign-in page.
 */
export const requireStaff = cache(async (workspaceSlug: string) => {
  await requireWorkspace(workspaceSlug);
  const sessionToken = await sessionTokenFromCookie();
  const signedIn = await findSignedInStaff(getDb(), { workspaceSlug, sessionToken });
  if (!signedIn) redirect(adminPath(workspaceSlug, "/sign-in"));
  return signedIn;
});
