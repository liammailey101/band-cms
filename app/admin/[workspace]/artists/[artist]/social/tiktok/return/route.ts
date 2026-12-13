import { adminPath, sessionTokenFromCookie } from "@/admin/request-context";
import { findSignedInStaff } from "@/admin/sign-in";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { finishTikTokConnection } from "@/social/accounts";
import { tiktokRedirectUri } from "@/social/redirect-uri";
import { tiktokGateway } from "@/social/tiktok";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Back from TikTok (via /_social/tiktok/callback): the signed-in TikTok account becomes the Artist's. */
export async function GET(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return withRequestLog("social.tiktok_return", request, { workspaceSlug: workspace }, async () => {
    const screen = adminPath(workspace, `/artists/${encodeURIComponent(artist)}/social`);
    const go = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    const db = getDb();
    const signedIn = await findSignedInStaff(db, { workspaceSlug: workspace, sessionToken: await sessionTokenFromCookie() });
    if (!signedIn) return go(adminPath(workspace, "/sign-in"));
    const url = new URL(request.url);
    try {
      await finishTikTokConnection(db, signedIn.staff, artist, { state: url.searchParams.get("state") ?? "", code: url.searchParams.get("code") ?? "" }, tiktokGateway(), tiktokRedirectUri(request.headers));
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      return go(`${screen}?error=${error.code}`);
    }
    return go(`${screen}?connected=tiktok`);
  });
}
