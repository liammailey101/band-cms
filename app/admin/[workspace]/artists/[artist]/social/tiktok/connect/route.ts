import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { startTikTokConnection } from "@/social/accounts";
import { tiktokRedirectUri } from "@/social/redirect-uri";
import { tiktokGateway } from "@/social/tiktok";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Connect the Artist's TikTok account: off to TikTok to sign in and allow Band CMS. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social`;
  return handleStaffForm(request, workspace, screen, async (signedIn) =>
    startTikTokConnection(getDb(), signedIn.staff, artist, tiktokGateway(), tiktokRedirectUri(request.headers)),
  );
}
