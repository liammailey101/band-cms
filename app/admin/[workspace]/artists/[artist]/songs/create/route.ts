import { songInput } from "@/admin/song-form";
import { handleStaffForm } from "@/admin/request-context";
import { createSong } from "@/content/songs";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a Song as a Draft, then open it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/songs`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const song = await createSong(getDb(), signedIn.staff, artist, songInput(form));
    return `${list}/${song.id}?saved=1`;
  });
}
