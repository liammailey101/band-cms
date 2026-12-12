import { field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { deleteTag, mergeTag, renameTag } from "@/media/media-tags";

type Context = { params: Promise<{ workspace: string; artist: string; tag: string }> };

/** Rename a tag, merge it into another (`into`), or delete it when unused, as `action` says. Back to the Tags screen. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, tag } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/media/tags`;
  // A refusal comes back to the tag's own row, opened, with the reason.
  const row = `${screen}?tag=${encodeURIComponent(tag)}#tag-${encodeURIComponent(tag)}`;
  return handleStaffForm(request, workspace, row, async (signedIn, form) => {
    const db = getDb();
    const action = field(form, "action");
    if (action === "rename") await renameTag(db, signedIn.staff, artist, tag, field(form, "name"));
    else if (action === "merge") await mergeTag(db, signedIn.staff, artist, tag, field(form, "into"));
    else if (action === "delete") await deleteTag(db, signedIn.staff, artist, tag);
    else throw new WorkspaceError("bulk-action-unknown");
    return `${screen}?done=${action}`;
  });
}
