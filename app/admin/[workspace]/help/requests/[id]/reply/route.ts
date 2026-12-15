import { adminOrigin, field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { platformOriginBeside } from "@/platform/workspace-invitations";
import { replyAsCustomer } from "@/support/help-inbox";

type Context = { params: Promise<{ workspace: string; id: string }> };

/** A Staff member answers one of their help requests from Get help (#276): it goes back to Band CMS as New. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, id } = await params;
  return handleStaffForm(request, workspace, `/help/requests/${id}`, async ({ staff }, form) => {
    await replyAsCustomer(getDb(), staff, { requestId: id, body: field(form, "message") }, { mailer: devMailer(), platformOrigin: platformOriginBeside(adminOrigin(request.headers)) });
    return `/help/requests/${id}?sent=1`;
  });
}
