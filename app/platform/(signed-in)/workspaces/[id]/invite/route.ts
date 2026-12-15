import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside, inviteWorkspaceOwner } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string }> };

/** Invite another owner to a Workspace. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}#invitations`,
    async (actor, form) => {
      await inviteWorkspaceOwner(getDb(), devMailer(), actor, { workspaceId: id, ownerName: field(form, "ownerName"), ownerEmail: field(form, "ownerEmail"), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
      return `/workspaces/${id}?invited=1#invitations`;
    },
    { ownerOnly: true },
  );
}
