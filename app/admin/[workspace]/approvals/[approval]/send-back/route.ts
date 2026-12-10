import { field, handleStaffForm } from "@/admin/request-context";
import { sendBack } from "@/content/approvals";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; approval: string }> };

/** Send a contributor's Draft back with a note saying what to change. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, approval } = await params;
  const onError = `/approvals?approval=${encodeURIComponent(approval)}#approval-${encodeURIComponent(approval)}`;
  return handleStaffForm(request, workspace, onError, async (signedIn, form) => {
    await sendBack(getDb(), signedIn.staff, approval, field(form, "note"));
    return "/approvals?sentBack=1";
  });
}
