import { adminPath, sessionTokenFromCookie } from "@/admin/request-context";
import { findSignedInStaff } from "@/admin/sign-in";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";
import { receiveMetaPages } from "@/social/accounts";
import { metaGateway } from "@/social/meta";
import { metaRedirectUri } from "@/social/redirect-uri";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Back from Facebook (via /_social/meta/callback): collect the Pages, then let Staff pick the Artist's. */
export async function GET(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return withRequestLog("social.meta_return", request, { workspaceSlug: workspace }, async () => {
    const screen = adminPath(workspace, `/artists/${encodeURIComponent(artist)}/social`);
    const go = (location: string) => new Response(null, { status: 303, headers: { location, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
    const db = getDb();
    const signedIn = await findSignedInStaff(db, { workspaceSlug: workspace, sessionToken: await sessionTokenFromCookie() });
    if (!signedIn) return go(adminPath(workspace, "/sign-in"));
    const url = new URL(request.url);
    const state = url.searchParams.get("state") ?? "";
    try {
      await receiveMetaPages(db, signedIn.staff, artist, { state, code: url.searchParams.get("code") ?? "" }, metaGateway(), metaRedirectUri(request.headers));
    } catch (error) {
      if (!(error instanceof WorkspaceError)) throw error;
      return go(`${screen}?error=${error.code}`);
    }
    return go(`${screen}?pick=${encodeURIComponent(state)}`);
  });
}
