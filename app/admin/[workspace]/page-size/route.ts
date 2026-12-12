import { isAdminList, saveListPageSize } from "@/admin/list-page-sizes";
import { field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** The list's own address inside the Workspace, from the form; anything else goes back to the Workspace's start page. */
function backTo(form: FormData) {
  const back = field(form, "back");
  // A path in the Workspace (`/staff?x=1`), or just settings for its start page (`?page=2`, or nothing).
  return /^(\/(?![/\\])|\?|#|$)[^\\\s]*$/.test(back) ? back : "";
}

/** Remember the rows-per-page a Staff member chose for one list, then show that list again from its first page. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  const form = await request.clone().formData().catch(() => new FormData());
  const back = backTo(form);
  return handleStaffForm(request, workspace, back, async ({ staff }, form) => {
    const list = field(form, "list");
    if (!isAdminList(list)) throw new WorkspaceError("page-size-invalid", "size");
    await saveListPageSize(getDb(), staff.id, list, Number(field(form, "size")));
    return back;
  });
}
