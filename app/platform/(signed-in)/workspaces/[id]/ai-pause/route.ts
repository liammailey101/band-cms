import { getDb } from "@/db/client";
import { setAiPausedAs } from "@/platform/ai-spend";
import { field, handlePlatformForm } from "@/platform/request-context";

type Context = { params: Promise<{ id: string }> };

/** Pause the AI site creator for one Workspace, or let it run again, with a reason its owners see (#277). Platform owners only. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/workspaces/${id}?form=ai-pause#ai`,
    async (actor, form) => {
      const paused = field(form, "paused") === "yes";
      await setAiPausedAs(getDb(), actor, { workspaceId: id, paused, reason: field(form, "reason") });
      return `/workspaces/${id}?${paused ? "ai-paused" : "ai-running"}=1#ai`;
    },
    { ownerOnly: true },
  );
}
