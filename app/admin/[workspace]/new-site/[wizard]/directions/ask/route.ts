import { handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { configuredDesignModel } from "@/ai/design-sessions";
import { getDb } from "@/db/client";
import { askWizardDirections } from "@/wizard/wizard-directions";

/** Three designs, thought through: the model's own time limit (270s) fits inside this. */
export const maxDuration = 300;

/** Ask the AI site creator for a set of Design directions, then show them. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/directions`, async (signedIn) => {
    const outcome = await askWizardDirections(getDb(), signedIn.staff, wizard, configuredDesignModel());
    // The creator asked the Designer first (#300): its asks show on the same screen.
    return outcome === "asking" ? `/new-site/${wizard}/directions#asks` : `/new-site/${wizard}/directions`;
  });
}
