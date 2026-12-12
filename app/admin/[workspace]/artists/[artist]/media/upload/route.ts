import { tagInputFrom } from "@/admin/media-tag-form";
import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { uploadMedia } from "@/media/media";
import { WorkspaceError } from "@/admin/workspace-error";

/** The most new items checked for copies already in the library, to keep the address short. */
const MAX_CHECKED = 50;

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
    const added: string[] = [];
    for (const file of files) {
      try {
        added.push((await uploadMedia(getDb(), signedIn.staff, artist, file, { tags })).id);
      } catch (error) {
        // Say how many got in before the refusal, so nobody uploads them twice.
        if (error instanceof WorkspaceError && added.length > 0) throw new WorkspaceError(error.code, error.field, String(added.length));
        throw error;
      }
    }
    // The new items' ids let the library say which are copies of files already there.
    return `${library}?uploaded=${added.length}&added=${added.slice(0, MAX_CHECKED).join(",")}`;
  });
}
