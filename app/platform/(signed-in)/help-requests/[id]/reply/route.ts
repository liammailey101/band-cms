import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside } from "@/platform/workspace-invitations";
import { replyAsPlatform } from "@/support/help-inbox";

type Context = { params: Promise<{ id: string }> };

/** Reply to a help request: emailed to whoever asked; then it waits on them, or is closed. Both Platform roles. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(request, `/help-requests/${id}?form=reply#reply`, async (actor, form) => {
    const close = field(form, "close") === "yes";
    const { emailed } = await replyAsPlatform(getDb(), actor, { requestId: id, body: field(form, "body"), close }, { mailer: devMailer(), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
    return `/help-requests/${id}?${emailed ? `replied=${close ? "closed" : "waiting"}` : "unsent=1"}`;
  });
}
