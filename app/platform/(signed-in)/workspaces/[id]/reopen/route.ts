import { stripeGateway } from "@/billing/gateway";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { reopenWorkspaceAs } from "@/platform/closed-workspaces";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string }> };

/** Reopen a Closed Workspace within its 90 days, with a reason its owners see. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}?form=closing#closing`,
    async (actor, form) => {
      await reopenWorkspaceAs(getDb(), actor, { workspaceId: id, reason: field(form, "reason") }, { gateway: stripeGateway(), mailer: devMailer(), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
      return `/workspaces/${id}?reopened=1#closing`;
    },
    { ownerOnly: true },
  );
}
