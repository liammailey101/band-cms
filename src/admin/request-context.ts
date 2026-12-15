import { cookies } from "next/headers";
import { FormProblems, problemsQuery } from "./forms/problems";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "../db/client";
import { adminPath } from "./paths";
import { isCrossSitePost, requestOrigin, seeOther } from "../routing/http";
import { addLogContext, log, tagRequest } from "../observability/log";
import { currentRequestId, withRequestLog } from "../observability/request-log";
import { WorkspaceError, workspaceErrorMessage } from "./workspace-error";
import { findSignedInStaff, findWorkspaceBySlug } from "./sign-in";
import { findViewAs, VIEW_AS_COOKIE } from "../platform/view-as";

/** Who is viewing as an owner, when Platform staff are (ADR 0013). */
export type ViewAs = { by: string; byId: string; expiresAt: Date; emergency: boolean };

export { adminPath, isCrossSitePost, seeOther };

/** Name of the admin session cookie. Each Workspace's cookie is scoped to its own path. */
const SESSION_COOKIE = "bandcms_session";

/** "https://admin.bandcms.com", from the request (the proxy has already checked the host). */
export const adminOrigin = requestOrigin;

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

/** The View as cookie (ADR 0013), on its Workspace's admin path only; empty with a past date to clear it. */
export function setViewAsCookie(response: NextResponse, request: Request, view: { workspaceSlug: string; token: string; expiresAt: Date }) {
  response.cookies.set(VIEW_AS_COOKIE, view.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: adminOrigin(request.headers).startsWith("https:"),
    path: adminPath(view.workspaceSlug),
    expires: view.expiresAt,
  });
}

/** Clear the View as cookie on its way back to the Platform admin. */
export function clearViewAsCookie(response: NextResponse, request: Request, workspaceSlug: string) {
  setViewAsCookie(response, request, { workspaceSlug, token: "", expiresAt: new Date(0) });
}

export async function viewAsTokenFromCookie() {
  return (await cookies()).get(VIEW_AS_COOKIE)?.value ?? "";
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
export const requireStaff = cache(async (workspaceSlug: string): Promise<SignedIn & { viewAs?: ViewAs }> => {
  await requireWorkspace(workspaceSlug);
  // Platform staff viewing as an owner (ADR 0013): read-only, which the proxy enforces.
  const viewAsToken = await viewAsTokenFromCookie();
  if (viewAsToken) {
    const viewing = await findViewAs(getDb(), workspaceSlug, viewAsToken);
    if (!viewing) redirect(adminPath(workspaceSlug, "/view-as/ended"));
    tagRequest({ requestId: await currentRequestId(), workspaceSlug, workspaceId: viewing.workspace.id, platformStaffId: viewing.viewAs.byId });
    return viewing;
  }
  const sessionToken = await sessionTokenFromCookie();
  const signedIn = await findSignedInStaff(getDb(), { workspaceSlug, sessionToken });
  if (!signedIn) redirect(adminPath(workspaceSlug, "/sign-in"));
  tagRequest({
    requestId: await currentRequestId(),
    workspaceSlug,
    workspaceId: signedIn.workspace.id,
    staffId: signedIn.staff.id,
  });
  return signedIn;
});

/**
 * The signed-in Staff member, who must be the Workspace owner: only owners
 * manage Artists and Sites. Anyone else sees not-found.
 */
export const requireOwner = cache(async (workspaceSlug: string) => {
  const signedIn = await requireStaff(workspaceSlug);
  if (!signedIn.staff.isOwner) notFound();
  return signedIn;
});

/** The signed-in Staff member and their Workspace, as forms receive them. */
export type SignedIn = NonNullable<Awaited<ReturnType<typeof findSignedInStaff>>>;

/**
 * For a posted admin form: the signed-in Staff member, or the response to send
 * instead (403 for a foreign form, or a non-owner on an owner-only route; a
 * redirect to sign in when signed out).
 */
async function staffForPost(request: Request, workspaceSlug: string, ownerOnly: boolean) {
  const forbidden = { refused: new Response("Forbidden", { status: 403 }), signedIn: null };
  if (isCrossSitePost(request)) return forbidden;
  // View as is read-only: the proxy refuses changes, and so does every form handler.
  if (await viewAsTokenFromCookie()) return forbidden;
  const signedIn = await findSignedInStaff(getDb(), {
    workspaceSlug,
    sessionToken: await sessionTokenFromCookie(),
  });
  if (!signedIn) return { refused: seeOther(adminPath(workspaceSlug, "/sign-in")), signedIn: null };
  if (ownerOnly && !signedIn.staff.isOwner) return forbidden;
  return { signedIn, refused: null };
}

/**
 * Handle a posted admin form. `action` does the work (and its own per-Artist
 * permission checks) and returns where to go next: an admin subpath, or a full
 * URL. A refused request (WorkspaceError) goes back to `onError` with its code,
 * and the setting at fault if any, for that screen to explain.
 */
export async function handleStaffForm(
  request: Request,
  workspaceSlug: string,
  onError: string,
  action: (signedIn: SignedIn, form: FormData) => Promise<string>,
  options: { ownerOnly?: boolean } = {},
) {
  return withRequestLog("admin.form.handled", request, { workspaceSlug }, async () => {
    const { signedIn, refused } = await staffForPost(request, workspaceSlug, options.ownerOnly ?? false);
    if (refused) return refused;
    addLogContext({ workspaceId: signedIn.workspace.id, staffId: signedIn.staff.id });
    // A form with no fields may arrive with no body at all.
    const form = await request.formData().catch(() => new FormData());
    try {
      const next = await action(signedIn, form);
      return seeOther(/^https?:\/\//.test(next) ? next : adminPath(workspaceSlug, next));
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      const problems = error instanceof FormProblems ? error.problems : null;
      log.info("admin.form.refused", { code: error.code, field: error.field, problemCount: problems?.length ?? 1 });
      const query = problems
        ? problemsQuery(problems)
        : new URLSearchParams({
            error: error.code,
            ...(error.field ? { field: error.field } : {}),
            ...(error.detail ? { detail: error.detail } : {}),
          });
      const [path, hash] = onError.split("#");
      const separator = path.includes("?") ? "&" : "?";
      return seeOther(adminPath(workspaceSlug, `${path}${separator}${query}${hash ? `#${hash}` : ""}`));
    }
  });
}

/** Handle a form posted to an owner-only route (managing Artists, Sites and Staff). */
export function handleOwnerForm(
  request: Request,
  workspaceSlug: string,
  onError: string,
  action: (owner: SignedIn, form: FormData) => Promise<string>,
) {
  return handleStaffForm(request, workspaceSlug, onError, action, { ownerOnly: true });
}

/**
 * A posted admin form that answers with a file to download, such as an
 * export. Refusals are as for handleStaffForm; a refused WorkspaceError
 * goes back to `onError`.
 */
export async function handleStaffDownload(
  request: Request,
  workspaceSlug: string,
  onError: string,
  action: (signedIn: SignedIn, form: FormData) => Promise<{ filename: string; contentType: string; body: string | ReadableStream<Uint8Array> }>,
  options: { ownerOnly?: boolean } = {},
) {
  return withRequestLog("admin.download", request, { workspaceSlug }, async () => {
    const { signedIn, refused } = await staffForPost(request, workspaceSlug, options.ownerOnly ?? false);
    if (refused) return refused;
    addLogContext({ workspaceId: signedIn.workspace.id, staffId: signedIn.staff.id });
    const form = await request.formData().catch(() => new FormData());
    try {
      const file = await action(signedIn, form);
      return new Response(file.body, {
        status: 200,
        headers: {
          "content-type": file.contentType,
          "content-disposition": `attachment; filename="${file.filename.replace(/[^\w.-]/g, "-")}"`,
          // Personal data: never kept by a cache.
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      log.info("admin.form.refused", { code: error.code, field: error.field });
      return seeOther(adminPath(workspaceSlug, `${onError}${onError.includes("?") ? "&" : "?"}error=${error.code}`));
    }
  });
}

/** A text field from a posted form; missing fields read as "". */
export function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Handle an admin request sent by script (such as one file of a drag-and-drop upload), answering
 * in JSON: what `action` returns, or `{ error, field, detail, message }` (the first problem) with
 * status 422 when refused.
 */
export async function handleStaffJson(request: Request, workspaceSlug: string, action: (signedIn: SignedIn, form: FormData) => Promise<Record<string, unknown>>) {
  return withRequestLog("admin.json.handled", request, { workspaceSlug }, async () => {
    const { signedIn, refused } = await staffForPost(request, workspaceSlug, false);
    if (refused) return refused;
    addLogContext({ workspaceId: signedIn.workspace.id, staffId: signedIn.staff.id });
    const form = await request.formData().catch(() => new FormData());
    try {
      return Response.json(await action(signedIn, form));
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      log.info("admin.form.refused", { code: error.code, field: error.field, problemCount: error instanceof FormProblems ? error.problems.length : 1 });
      return Response.json({ error: error.code, field: error.field ?? null, detail: error.detail ?? null, message: workspaceErrorMessage(error.code) }, { status: 422 });
    }
  });
}
