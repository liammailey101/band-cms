import { handleStaffForm } from "@/admin/request-context";
import { field } from "@/admin/request-context";
import { saveWizardBrief } from "@/wizard/site-wizards";
import { getDb } from "@/db/client";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";

/** Save the wizard's brief step and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/brief`, async (signedIn, form) => {
    await saveWizardBrief(getDb(), signedIn.staff, wizard, field(form, "brief"));
    return `/new-site/${wizard}/images`;
  });
}
