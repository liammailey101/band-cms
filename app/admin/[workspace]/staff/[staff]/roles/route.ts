import { handleOwnerForm } from "@/admin/request-context";
import { roleChangesFromForm, setStaffRoles } from "@/admin/staff";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; staff: string }> };

/** Save a Staff member's role on each Artist. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, staff } = await params;
  const staffPath = `/staff/${encodeURIComponent(staff)}`;
  return handleOwnerForm(request, workspace, staffPath, async (owner, form) => {
    await setStaffRoles(getDb(), owner.workspace.id, staff, roleChangesFromForm(form));
    return "/staff";
  });
}
