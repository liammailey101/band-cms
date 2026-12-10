import { handleStaffForm } from "@/admin/request-context";
import { connectBandsintown } from "@/content/bandsintown";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Connect the Artist's Bandsintown and sync its upcoming Gigs. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/bandsintown`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await connectBandsintown(getDb(), signedIn.staff, artist, form);
    return `${screen}?connected=1`;
  });
}
