import { handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { configuredDesignModel } from "@/ai/design-sessions";
import { getDb } from "@/db/client";
import { askDesignQuestions } from "@/wizard/design-questions";

/** A few short questions: well under a design's time. */
export const maxDuration = 120;

/** Ask the AI site creator for the design questions, then show them. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/questions`, async (signedIn) => {
    await askDesignQuestions(getDb(), signedIn.staff, wizard, configuredDesignModel());
    return `/new-site/${wizard}/questions`;
  });
}
