import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { uploadMedia } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add one or more files to the Artist's media library. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const library = `/artists/${encodeURIComponent(artist)}/media`;
  return handleStaffForm(request, workspace, library, async (signedIn, form) => {
    const files = form.getAll("file").filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length === 0) await uploadMedia(getDb(), signedIn.staff, artist, new File([], ""));
    for (const file of files) await uploadMedia(getDb(), signedIn.staff, artist, file);
    return `${library}?uploaded=${files.length}`;
  });
}
