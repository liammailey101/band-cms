import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { disconnectMailingList } from "@/mailing/mailing-lists";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Forget the Artist's mailing list connection and its API key. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/mailing-list`;
  return handleStaffForm(request, workspace, screen, async (signedIn) => {
    await disconnectMailingList(getDb(), signedIn.staff, artist);
    return `${screen}?disconnected=1`;
  });
}
