import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { disconnectSocialAccount } from "@/social/accounts";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Forget one of the Artist's Social accounts and its token. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await disconnectSocialAccount(getDb(), signedIn.staff, artist, field(form, "network"));
    return `${screen}?disconnected=1`;
  });
}
