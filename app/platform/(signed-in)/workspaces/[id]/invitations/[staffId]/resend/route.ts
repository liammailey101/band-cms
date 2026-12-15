import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside, resendOwnerInvitation } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string; staffId: string }> };

/** Send an unused owner invitation again. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id, staffId } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}#invitations`,
    async (actor) => {
      await resendOwnerInvitation(getDb(), devMailer(), actor, { workspaceId: id, staffId, adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
      return `/workspaces/${id}?resent=1#invitations`;
    },
    { ownerOnly: true },
  );
}
