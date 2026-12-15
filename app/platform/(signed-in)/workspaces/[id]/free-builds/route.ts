import { getDb } from "@/db/client";
import { giveFreeBuildsAs } from "@/platform/free-builds";
import { field, handlePlatformForm } from "@/platform/request-context";

type Context = { params: Promise<{ id: string }> };

/** Give a Workspace free builds of the AI site creator. Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}?form=ai#ai`,
    async (actor, form) => {
      await giveFreeBuildsAs(getDb(), actor, { workspaceId: id, count: field(form, "count"), reason: field(form, "reason") });
      return `/workspaces/${id}?given=1#ai`;
    },
    { ownerOnly: true, keep: ["count"] },
  );
}
