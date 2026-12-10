import { gigInput } from "@/admin/gig-form";
import { field, handleStaffForm } from "@/admin/request-context";
import { createGig } from "@/content/gigs";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a Gig as a Draft, then open it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/gigs`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const gig = await createGig(getDb(), signedIn.staff, artist, gigInput((name) => field(form, name)));
    return `${list}/${gig.id}?saved=1`;
  });
}
