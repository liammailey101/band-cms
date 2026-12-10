import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { approveFanStory } from "@/fans/fan-stories";

type Context = { params: Promise<{ workspace: string; artist: string; story: string }> };

/** Approve a Fan story: it shows on the Artist's Sites. From the Approval queue, back to it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, story } = await params;
  const storyPath = `/artists/${encodeURIComponent(artist)}/fan-stories/${encodeURIComponent(story)}`;
  return handleStaffForm(request, workspace, storyPath, async (signedIn, form) => {
    await approveFanStory(getDb(), signedIn.staff, artist, story);
    return field(form, "from") === "approvals" ? "/approvals?storyApproved=1" : `${storyPath}?approved=1`;
  });
}
