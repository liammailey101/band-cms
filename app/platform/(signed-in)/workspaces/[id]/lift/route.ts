import { getDb } from "@/db/client";
import { field, handlePlatformForm } from "@/platform/request-context";
import { liftSuspensionAs } from "@/platform/suspension";

type Context = { params: Promise<{ id: string }> };

/** Lift a Workspace's suspension by hand, with a reason its owners see. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}?form=standing#standing`,
    async (actor, form) => {
      await liftSuspensionAs(getDb(), actor, { workspaceId: id, reason: field(form, "reason") });
      return `/workspaces/${id}?lifted=1#standing`;
    },
    { ownerOnly: true },
  );
}
