import { field, handleStaffForm } from "@/admin/request-context";
import { createVideoGallery } from "@/content/video-galleries";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Start a Video gallery as a Draft, then open it to add videos. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/video-galleries`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const gallery = await createVideoGallery(getDb(), signedIn.staff, artist, { title: field(form, "title"), date: field(form, "date") });
    return `${list}/${gallery.id}?saved=1`;
  });
}
