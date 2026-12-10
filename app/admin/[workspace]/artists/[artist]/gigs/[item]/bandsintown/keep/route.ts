import { handleStaffForm } from "@/admin/request-context";
import { decideBandsintownChanges } from "@/content/bandsintown";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; item: string }> };

/** Keep the Gig as edited here, ignoring Bandsintown's held changes. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, item } = await params;
  const gig = `/artists/${encodeURIComponent(artist)}/gigs/${encodeURIComponent(item)}`;
  return handleStaffForm(request, workspace, gig, async (signedIn) => {
    await decideBandsintownChanges(getDb(), signedIn.staff, artist, item, "keep");
    return `${gig}?bandsintown=keep`;
  });
}
