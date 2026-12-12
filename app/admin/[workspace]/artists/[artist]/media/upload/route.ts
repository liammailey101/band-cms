import { tagInputFrom } from "@/admin/media-tag-form";
import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { uploadMedia } from "@/media/media";
import { WorkspaceError } from "@/admin/workspace-error";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add one or more files to the Artist's media library, all with the tags given. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const library = `/artists/${encodeURIComponent(artist)}/media`;
  return handleStaffForm(request, workspace, library, async (signedIn, form) => {
    const files = form.getAll("file").filter((value): value is File => value instanceof File && value.size > 0);
    if (files.length === 0) throw new WorkspaceError("media-missing", "file");
    // The whole batch gets the same tags; each item's can be changed after.
    const tags = tagInputFrom(form);
    let added = 0;
    for (const file of files) {
      try {
        await uploadMedia(getDb(), signedIn.staff, artist, file, { tags });
      } catch (error) {
        // Say how many got in before the refusal, so nobody uploads them twice.
        if (error instanceof WorkspaceError && added > 0) throw new WorkspaceError(error.code, error.field, String(added));
        throw error;
      }
      added++;
    }
    return `${library}?uploaded=${added}`;
  });
}
