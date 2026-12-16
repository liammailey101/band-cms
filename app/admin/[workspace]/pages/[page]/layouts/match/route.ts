import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { configuredDesignModel } from "@/ai/design-sessions";
import { matchTheLook } from "@/ai/match-look";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; page: string }> };

/** A step can take the model a few minutes, more with the accessibility check and the creator's fixes (#213). */
export const maxDuration = 800;

/** Match the look (#299): one AI step restyles the Page after Try another layout, then the Refine with AI screen shows it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, page } = await params;
  const builder = `/pages/${encodeURIComponent(page)}?tab=page#layout-title`;
  return handleStaffForm(request, workspace, builder, async ({ staff }) => {
    const { siteId, sessionId, step } = await matchTheLook(getDb(), staff, page, configuredDesignModel(), { check: designCheckRun(adminOrigin(request.headers)) });
    const result = step.asking ? "asked" : step.ok ? "step" : "step-failed";
    return `/sites/${encodeURIComponent(siteId)}/design/${encodeURIComponent(sessionId)}?${result}=${step.number}#step-${step.number}`;
  });
}
