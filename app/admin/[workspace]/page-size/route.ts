import { isAdminList, saveListPageSize } from "@/admin/list-page-sizes";
import { backTo } from "@/admin/list-back";
import { field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Remember the rows-per-page a Staff member chose for one list, then show that list again from its first page. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  const form = await request.clone().formData().catch(() => new FormData());
  const back = backTo(form);
  return handleStaffForm(request, workspace, back, async ({ staff }, form) => {
    const list = field(form, "list");
    if (!isAdminList(list)) throw new WorkspaceError("page-size-invalid");
    await saveListPageSize(getDb(), staff.id, list, Number(field(form, "size")));
    return back;
  });
}
