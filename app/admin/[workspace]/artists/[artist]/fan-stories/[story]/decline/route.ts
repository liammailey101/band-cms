import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { declineFanStory } from "@/fans/fan-stories";

type Context = { params: Promise<{ workspace: string; artist: string; story: string }> };

/** Decline a Fan story, or take an approved one down: it stops showing on Sites. From the Approval queue, back to it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, story } = await params;
  const storyPath = `/artists/${encodeURIComponent(artist)}/fan-stories/${encodeURIComponent(story)}`;
  return handleStaffForm(request, workspace, storyPath, async (signedIn, form) => {
    await declineFanStory(getDb(), signedIn.staff, artist, story);
    return field(form, "from") === "approvals" ? "/approvals?storyDeclined=1" : `${storyPath}?declined=1`;
  });
}
