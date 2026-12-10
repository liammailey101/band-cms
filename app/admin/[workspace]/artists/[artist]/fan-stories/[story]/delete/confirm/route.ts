import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { deleteFanStory } from "@/fans/fan-stories";

type Context = { params: Promise<{ workspace: string; artist: string; story: string }> };

/** Delete a Fan story and its photos, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, story } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/fan-stories`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(story)}`, async (signedIn) => {
    await deleteFanStory(getDb(), signedIn.staff, artist, story);
    return `${list}?deleted=1`;
  });
}
