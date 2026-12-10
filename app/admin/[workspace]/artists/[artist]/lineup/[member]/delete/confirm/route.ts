import { handleStaffForm } from "@/admin/request-context";
import { deleteLineupMember } from "@/content/lineup";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; member: string }> };

/** Delete a Line-up member, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, member } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/lineup`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(member)}`, async (signedIn) => {
    await deleteLineupMember(getDb(), signedIn.staff, artist, member);
    return `${list}?deleted=1`;
  });
}
