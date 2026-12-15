import { handleStaffForm } from "@/admin/request-context";
import { field } from "@/admin/request-context";
import { saveWizardPurpose } from "@/wizard/site-wizards";
import { getDb } from "@/db/client";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";

/** Save the wizard's purpose step and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/purpose`, async (signedIn, form) => {
    await saveWizardPurpose(getDb(), signedIn.staff, wizard, field(form, "purpose"));
    return `/new-site/${wizard}/features`;
  });
}
