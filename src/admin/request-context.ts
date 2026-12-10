import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "../db/client";
import { findSignedInStaff, findWorkspaceBySlug } from "./sign-in";

/** Name of the admin session cookie. Each Workspace's cookie is scoped to its own path. */
export const SESSION_COOKIE = "bandcms_session";

/** Public path of an admin screen, e.g. adminPath("midnight-mango", "/sign-in"). */
export function adminPath(workspaceSlug: string, subpath = "") {
  return `/${workspaceSlug}${subpath}`;
}

/** Cookie settings that keep a session to its own Workspace's sign-in address. */
export function sessionCookieOptions(workspaceSlug: string, secure: boolean, expires: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure,
    path: adminPath(workspaceSlug),
    expires,
  };
}

/** "https://admin.bandcms.com", from the request (the proxy has already checked the host). */
export function adminOrigin(requestHeaders: Headers) {
  const host = requestHeaders.get("host") ?? "";
  const proto =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    (process.env.NODE_ENV === "production" ? "https" : "http");
  return `${proto}://${host}`;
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
  const sessionToken = (await cookies()).get(SESSION_COOKIE)?.value ?? "";
  const signedIn = await findSignedInStaff(getDb(), { workspaceSlug, sessionToken });
  if (!signedIn) redirect(adminPath(workspaceSlug, "/sign-in"));
  return signedIn;
});
