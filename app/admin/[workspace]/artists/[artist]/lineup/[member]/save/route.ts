import { memberInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { updateLineupMember } from "@/content/lineup";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; member: string }> };

/** Save a Line-up member, live on every Site. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, member } = await params;
  const memberPath = `/artists/${encodeURIComponent(artist)}/lineup/${encodeURIComponent(member)}`;
  return handleStaffForm(request, workspace, memberPath, async (signedIn, form) => {
    await updateLineupMember(getDb(), signedIn.staff, artist, member, memberInput(form));
    return `${memberPath}?saved=1`;
  });
}
