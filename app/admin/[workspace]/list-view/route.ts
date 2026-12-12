import { backTo } from "@/admin/list-back";
import { hasListViews, saveListView } from "@/admin/list-page-sizes";
import { field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Remember whether a Staff member sees a list as a grid or a list, then show it again as it was. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  const form = await request.clone().formData().catch(() => new FormData());
  const back = backTo(form);
  return handleStaffForm(request, workspace, back, async ({ staff }, form) => {
    const list = field(form, "list");
    if (!hasListViews(list)) throw new WorkspaceError("list-view-invalid");
    await saveListView(getDb(), staff.id, list, field(form, "view"));
    return back;
  });
}
