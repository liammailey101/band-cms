import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { askReplyFrom } from "@/ai/creator-asks";
import { designCheckRun } from "@/ai/design-checks";
import { configuredDesignModel } from "@/ai/design-sessions";
import { answerStepAsk } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string; ask: string }> };

/** The last answer carries the step on, which can take the model a few minutes with the accessibility check (#213). */
export const maxDuration = 800;

/** Answer one of a step's Creator asks (#300), send a photo, or skip it; the last one carries the step on. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session, ask } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}?ask=${encodeURIComponent(ask)}#ask-${encodeURIComponent(ask)}`, async ({ staff }, form) => {
    const done = await answerStepAsk(getDb(), staff, site, session, ask, askReplyFrom(form), configuredDesignModel(), { check: designCheckRun(adminOrigin(request.headers)) });
    // Others still open; or every one answered, and another request (another tab) is carrying the step on.
    if (!done.carriedOn) return done.asking ? `${screen}?answered=${done.number}#step-${done.number}` : `${screen}#step-${done.number}`;
    return `${screen}?${done.ok ? "step" : "step-failed"}=${done.number}#step-${done.number}`;
  });
}
