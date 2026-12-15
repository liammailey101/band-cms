import { stripeGateway } from "@/billing/gateway";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { closeWorkspaceAs } from "@/platform/closed-workspaces";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string }> };

/** Close a Workspace, with a reason its owners see: Sites offline at once, billing stops at the end of the period, everything deleted after 90 days. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}?form=closing#closing`,
    async (actor, form) => {
      await closeWorkspaceAs(getDb(), actor, { workspaceId: id, reason: field(form, "reason"), understood: field(form, "understood") === "yes" }, { gateway: stripeGateway(), mailer: devMailer(), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
      return `/workspaces/${id}?closed=1#closing`;
    },
    { ownerOnly: true },
  );
}
