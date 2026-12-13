import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { startMetaConnection } from "@/social/accounts";
import { metaGateway } from "@/social/meta";
import { metaRedirectUri } from "@/social/redirect-uri";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Connect the Artist's Facebook Page and Instagram account: off to Facebook to sign in and allow Band CMS. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social`;
  return handleStaffForm(request, workspace, screen, async (signedIn) =>
    startMetaConnection(getDb(), signedIn.staff, artist, metaGateway(), metaRedirectUri(request.headers)),
  );
}
