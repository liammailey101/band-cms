import { field, handleStaffForm } from "@/admin/request-context";
import { sendBack } from "@/content/approvals";
import { getDb } from "@/db/client";
import { dropSocialPostRequest } from "@/social/requests";

type Context = { params: Promise<{ workspace: string; approval: string }> };

/** Send a contributor's Draft back with a note saying what to change. The Social post set up with it, if any, won't go. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, approval } = await params;
  const onError = `/approvals?approval=${encodeURIComponent(approval)}#approval-${encodeURIComponent(approval)}`;
  return handleStaffForm(request, workspace, onError, async (signedIn, form) => {
    const item = await sendBack(getDb(), signedIn.staff, approval, field(form, "note"));
    await dropSocialPostRequest(getDb(), item.id);
    return "/approvals?sentBack=1";
  });
}
