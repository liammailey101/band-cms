import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  adminOrigin,
  adminPath,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/admin/request-context";
import { endSession } from "@/admin/sign-in";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Sign out of this Workspace only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  await endSession(getDb(), (await cookies()).get(SESSION_COOKIE)?.value ?? "");

  const response = new NextResponse(null, {
    status: 303,
    headers: { location: adminPath(workspaceSlug, "/sign-in") },
  });
  const secure = adminOrigin(request.headers).startsWith("https:");
  response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(workspaceSlug, secure, new Date(0)));
  return response;
}
