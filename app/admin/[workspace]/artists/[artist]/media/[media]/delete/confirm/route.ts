import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { deleteMedia } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string; media: string }> };

/** Delete a media item and its files, once the delete screen has said where it is used. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, media } = await params;
  const library = `/artists/${encodeURIComponent(artist)}/media`;
  return handleStaffForm(request, workspace, `${library}/${encodeURIComponent(media)}`, async (signedIn) => {
    await deleteMedia(getDb(), signedIn.staff, artist, media);
    return `${library}?deleted=1`;
  });
}
