import { field, handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { configuredDesignModel } from "@/ai/design-sessions";
import { getDb } from "@/db/client";
import { mixWizardDirections } from "@/wizard/wizard-directions";

/** One design, thought through: the model's own time limit (270s) fits inside this. */
export const maxDuration = 300;

/** Ask for a new direction mixing those offered, as the Designer said. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/directions`, async (signedIn, form) => {
    await mixWizardDirections(getDb(), signedIn.staff, wizard, { instruction: field(form, "instruction") }, configuredDesignModel());
    return `/new-site/${wizard}/directions`;
  });
}
