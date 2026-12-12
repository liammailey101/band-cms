import { tagInputFrom } from "@/admin/media-tag-form";
import { field, handleStaffJson } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { uploadMedia } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/**
 * One file of a drag-and-drop upload, sent by script so its progress can be shown: the file, the
 * batch's tags, and the file's own alt text. Answers `{ id }`, or the refusal in JSON.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return handleStaffJson(request, workspace, async (signedIn, form) => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkspaceError("media-missing", "file");
    const item = await uploadMedia(getDb(), signedIn.staff, artist, file, { tags: tagInputFrom(form), altText: field(form, "altText") });
    return { id: item.id };
  });
}
