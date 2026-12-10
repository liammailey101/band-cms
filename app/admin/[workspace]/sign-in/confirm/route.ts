import { NextResponse } from "next/server";
import {
  adminOrigin,
  adminPath,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/admin/request-context";
import { redeemSignInLink } from "@/admin/sign-in";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Use a sign-in link: start a session for this Workspace and go to its admin home. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  const form = await request.formData();
  const token = String(form.get("token") ?? "");

  const session = await redeemSignInLink(getDb(), { workspaceSlug, token });
  if (!session) return seeOther(adminPath(workspaceSlug, "/sign-in?failed=1"));

  const response = seeOther(adminPath(workspaceSlug));
  const secure = adminOrigin(request.headers).startsWith("https:");
  response.cookies.set(
    SESSION_COOKIE,
    session.sessionToken,
    sessionCookieOptions(workspaceSlug, secure, session.expiresAt),
  );
  return response;
}

function seeOther(location: string) {
  return new NextResponse(null, { status: 303, headers: { location } });
}
