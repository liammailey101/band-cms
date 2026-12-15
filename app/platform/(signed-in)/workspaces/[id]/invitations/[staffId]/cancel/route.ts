import { getDb } from "@/db/client";
import { handlePlatformForm } from "@/platform/request-context";
import { cancelOwnerInvitation } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string; staffId: string }> };

/** Cancel an unused owner invitation. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id, staffId } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}#invitations`,
    async (actor) => {
      await cancelOwnerInvitation(getDb(), actor, { workspaceId: id, staffId });
      return `/workspaces/${id}?cancelled=1#invitations`;
    },
    { ownerOnly: true },
  );
}
