import { handleOwnerForm } from "@/admin/request-context";
import { removeStaff } from "@/admin/staff";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; staff: string }> };

/** Remove a Staff member from the Workspace; their sessions end. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, staff } = await params;
  return handleOwnerForm(request, workspace, `/staff/${encodeURIComponent(staff)}`, async (owner) => {
    await removeStaff(getDb(), owner.workspace.id, staff);
    return "/staff";
  });
}
