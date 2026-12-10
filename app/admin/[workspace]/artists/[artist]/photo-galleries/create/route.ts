import { field, handleStaffForm } from "@/admin/request-context";
import { createPhotoGallery } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Start a Photo gallery as a Draft, then open it to add photos. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/photo-galleries`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const gallery = await createPhotoGallery(getDb(), signedIn.staff, artist, { title: field(form, "title"), date: field(form, "date") });
    return `${list}/${gallery.id}?saved=1`;
  });
}
