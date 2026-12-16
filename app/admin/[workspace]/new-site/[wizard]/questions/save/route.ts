import { handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { getDb } from "@/db/client";
import { saveQuestionAnswers } from "@/wizard/design-questions";

/** Save the design questions' answers and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/questions`, async (signedIn, form) => {
    const sent = Object.fromEntries([...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    await saveQuestionAnswers(getDb(), signedIn.staff, wizard, sent);
    return `/new-site/${wizard}/check`;
  });
}
