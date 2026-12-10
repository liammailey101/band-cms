import { memberInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { addLineupMember } from "@/content/lineup";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a Line-up member at the end of the line-up. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/lineup`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const member = await addLineupMember(getDb(), signedIn.staff, artist, memberInput(form));
    return `${list}/${member.id}?added=1`;
  });
}
