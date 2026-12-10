import { handleStaffForm } from "@/admin/request-context";
import { disconnectBandsintown } from "@/content/bandsintown";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Forget the Artist's Bandsintown connection; synced Gigs stay. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/bandsintown`;
  return handleStaffForm(request, workspace, screen, async (signedIn) => {
    await disconnectBandsintown(getDb(), signedIn.staff, artist);
    return `${screen}?disconnected=1`;
  });
}
