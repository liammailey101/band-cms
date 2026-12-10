import { handleStaffForm } from "@/admin/request-context";
import { syncBandsintownNow } from "@/content/bandsintown";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Sync the Artist's Gigs with Bandsintown now. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/bandsintown`;
  return handleStaffForm(request, workspace, screen, async (signedIn) => {
    await syncBandsintownNow(getDb(), signedIn.staff, artist);
    return `${screen}?synced=1`;
  });
}
