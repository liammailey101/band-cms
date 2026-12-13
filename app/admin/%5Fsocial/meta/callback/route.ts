import { adminPath } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { connectionDestination } from "@/social/accounts";

/**
 * Where Facebook sends Staff back after they allow (or refuse) Band CMS, on
 * the admin host at /_social/meta/callback: one fixed address, as Meta
 * requires. Passes them on to their own Workspace's screen, where they are
 * signed in, which finishes the connection. An unknown or expired state goes nowhere.
 */
export async function GET(request: Request) {
  return withRequestLog("social.meta_callback", request, {}, async () => {
    const url = new URL(request.url);
    const state = url.searchParams.get("state") ?? "";
    const destination = state ? await connectionDestination(getDb(), state) : null;
    if (!destination) return new Response("This connection has expired. Go back to Band CMS and press Connect again.", { status: 404 });
    const screen = adminPath(destination.workspaceSlug, `/artists/${destination.artistId}/social`);
    const code = url.searchParams.get("code");
    if (!code) return new Response(null, { status: 303, headers: { location: `${screen}?error=social-connection-refused` } });
    const next = new URLSearchParams({ state, code });
    return new Response(null, { status: 303, headers: { location: `${screen}/meta/return?${next}`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  });
}
