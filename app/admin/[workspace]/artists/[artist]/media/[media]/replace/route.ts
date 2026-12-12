import { handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { replaceMediaFile } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string; media: string }> };

/** Swap a media item's file for another of the same kind, keeping every place it is used. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, media } = await params;
  const item = `/artists/${encodeURIComponent(artist)}/media/${encodeURIComponent(media)}`;
  return handleStaffForm(request, workspace, item, async (signedIn, form) => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkspaceError("media-missing", "file");
    await replaceMediaFile(getDb(), signedIn.staff, artist, media, file);
    return `${item}?replaced=1`;
  });
}
