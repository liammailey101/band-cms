import { handleStaffForm } from "@/admin/request-context";
import { askReplyFrom } from "@/ai/creator-asks";
import { getDb } from "@/db/client";
import { answerWizardAsk } from "@/wizard/wizard-asks";

type Context = { params: Promise<{ workspace: string; wizard: string; ask: string }> };

/** Answer one of the creator's asks in a New Site wizard (#300), send a photo, or skip it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, ask } = await params;
  const screen = `/new-site/${encodeURIComponent(wizard)}/directions`;
  return handleStaffForm(request, workspace, `${screen}?ask=${encodeURIComponent(ask)}#ask-${encodeURIComponent(ask)}`, async ({ staff }, form) => {
    const { open } = await answerWizardAsk(getDb(), staff, wizard, ask, askReplyFrom(form));
    return `${screen}?answered=${open ? "some" : "all"}#asks`;
  });
}
