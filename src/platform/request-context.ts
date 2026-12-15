import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { cache } from "react";
import { getDb } from "../db/client";
import { addLogContext, log } from "../observability/log";
import { withRequestLog } from "../observability/request-log";
import { isCrossSitePost, requestOrigin, seeOther } from "../routing/http";
import { PlatformError } from "./platform-error";
import { findPlatformSession, findSignedInPlatformStaff, type PlatformSession, type RelyingParty, type SignedInPlatformStaff } from "./sign-in";

export { isCrossSitePost, seeOther };

/**
 * The Platform admin's session cookie. Its own name, and kept to the Platform
 * admin's host (no Domain attribute), so it never reaches a Workspace's admin
 * and a Workspace's cookie never reaches here (ADR 0012).
 */
export const PLATFORM_SESSION_COOKIE = "bandcms_platform_session";

export const platformOrigin = requestOrigin;

/** Passkeys belong to the Platform admin's host. */
export function relyingParty(headers: Headers): RelyingParty {
  const origin = platformOrigin(headers);
  return { id: new URL(origin).hostname, origin };
}

export async function platformSessionToken() {
  return (await cookies()).get(PLATFORM_SESSION_COOKIE)?.value ?? "";
}

export function setPlatformSessionCookie(response: NextResponse, request: Request, session: { token: string; expiresAt: Date }) {
  response.cookies.set(PLATFORM_SESSION_COOKIE, session.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: platformOrigin(request.headers).startsWith("https:"),
    path: "/",
    expires: session.expiresAt,
  });
}

export function clearPlatformSessionCookie(response: NextResponse, request: Request) {
  setPlatformSessionCookie(response, request, { token: "", expiresAt: new Date(0) });
}

/** The current session at either stage, for the second-step screens. */
export async function currentPlatformSession() {
  return findPlatformSession(getDb(), await platformSessionToken());
}

/**
 * The signed-in Platform staff member. Every Platform admin screen calls this
 * first: anyone else is sent to sign in, or to their second step if they are
 * part way through.
 */
export const requirePlatformStaff = cache(async (): Promise<SignedInPlatformStaff> => {
  const found = await currentPlatformSession();
  if (!found) redirect("/sign-in");
  if (found.session.stage !== "signed-in") redirect("/sign-in/second-step");
  addLogContext({ platformStaffId: found.staff.id });
  return found.staff;
});

/** A screen for Platform owners only: Platform support see not-found. */
export const requirePlatformOwnerScreen = cache(async () => {
  const staff = await requirePlatformStaff();
  if (staff.role !== "owner") notFound();
  return staff;
});

/** A text field from a posted form; missing fields read as "". */
export function field(form: FormData, name: string) {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * Handle a form posted to the Platform admin. `action` does the work and
 * returns the path to go to next. A refused request (PlatformError) goes back
 * to `onError` with its code and field, and the `keep` fields' typed values
 * (never anything private: they travel in the address).
 */
export async function handlePlatformForm(
  request: Request,
  onError: string,
  action: (staff: SignedInPlatformStaff, form: FormData) => Promise<string>,
  options: { ownerOnly?: boolean; keep?: readonly string[] } = {},
) {
  return withRequestLog("platform.form.handled", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const staff = await findSignedInPlatformStaff(getDb(), await platformSessionToken());
    if (!staff) return seeOther("/sign-in");
    if (options.ownerOnly && staff.role !== "owner") return new Response("Forbidden", { status: 403 });
    addLogContext({ platformStaffId: staff.id });
    const form = await request.formData().catch(() => new FormData());
    try {
      return seeOther(await action(staff, form));
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      log.info("platform.form.refused", { code: error.code, field: error.field });
      const query = new URLSearchParams({ error: error.code, ...(error.field ? { field: error.field } : {}) });
      for (const name of options.keep ?? []) if (field(form, name)) query.set(name, field(form, name));
      const [path, hash] = onError.split("#");
      return seeOther(`${path}${path.includes("?") ? "&" : "?"}${query}${hash ? `#${hash}` : ""}`);
    }
  });
}

/** A Platform owner's form that answers with a file to download, such as a Closed Workspace's Artist export. Refusals go back to `onError`, as for handlePlatformForm. */
export async function handlePlatformDownload(
  request: Request,
  onError: string,
  action: (staff: SignedInPlatformStaff, form: FormData) => Promise<{ filename: string; contentType: string; body: ReadableStream<Uint8Array> | string }>,
) {
  return withRequestLog("platform.download", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    const staff = await findSignedInPlatformStaff(getDb(), await platformSessionToken());
    if (!staff) return seeOther("/sign-in");
    if (staff.role !== "owner") return new Response("Forbidden", { status: 403 });
    addLogContext({ platformStaffId: staff.id });
    const form = await request.formData().catch(() => new FormData());
    try {
      const file = await action(staff, form);
      return new Response(file.body, {
        headers: {
          "content-type": file.contentType,
          "content-disposition": `attachment; filename="${file.filename.replace(/[^\w.-]/g, "-")}"`,
          // Personal data: never kept by a cache.
          "cache-control": "no-store",
          "x-content-type-options": "nosniff",
        },
      });
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      log.info("platform.form.refused", { code: error.code, field: error.field });
      const [path, hash] = onError.split("#");
      const query = new URLSearchParams({ error: error.code, ...(error.field ? { field: error.field } : {}) });
      return seeOther(`${path}${path.includes("?") ? "&" : "?"}${query}${hash ? `#${hash}` : ""}`);
    }
  });
}

type SignedInSession = { sessionToken: string; expiresAt: Date };

/**
 * A second-step answer: a typed code posted as a form, or a passkey's answer
 * as JSON (`answers: "json"`). Success swaps the cookie for the signed-in
 * session and goes to the Platform admin's home. A wrong code or refused
 * passkey goes back to the second step; a sign-in that has ended goes back to
 * the start (JSON says where in `next`).
 */
export async function handleSecondStep(
  request: Request,
  answers: "form" | "json",
  action: (found: PlatformSession | null, request: Request) => Promise<SignedInSession>,
) {
  return withRequestLog("platform.second_step.handled", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    try {
      const signedIn = await action(await currentPlatformSession(), request);
      const response = answers === "json" ? NextResponse.json({ next: "/" }) : seeOther("/");
      setPlatformSessionCookie(response, request, { token: signedIn.sessionToken, expiresAt: signedIn.expiresAt });
      return response;
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      const retry = error.code === "code-wrong" || error.code === "passkey-failed";
      const next = retry ? `/sign-in/second-step?error=${error.code}` : `/sign-in?error=${error.code}`;
      return answers === "json" ? NextResponse.json({ message: error.message, next: retry ? null : next }, { status: 422 }) : seeOther(next);
    }
  });
}

/** The JSON a passkey options request answers with, or a 422 (with where to go) when this sign-in can't use one. */
export async function handlePasskeyOptions(request: Request, action: (found: PlatformSession | null) => Promise<unknown>) {
  return withRequestLog("platform.passkey.options", request, {}, async () => {
    if (isCrossSitePost(request)) return new Response("Forbidden", { status: 403 });
    try {
      return NextResponse.json(await action(await currentPlatformSession()));
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      return NextResponse.json({ message: error.message, next: `/sign-in?error=${error.code}` }, { status: 422 });
    }
  });
}
