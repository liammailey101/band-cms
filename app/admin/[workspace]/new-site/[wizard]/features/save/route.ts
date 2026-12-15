import { handleStaffForm } from "@/admin/request-context";
import { saveWizardFeatures } from "@/wizard/site-wizards";
import { getDb } from "@/db/client";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";

/** Save the wizard's features step and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/features`, async (signedIn, form) => {
    await saveWizardFeatures(getDb(), signedIn.staff, wizard, form.getAll("features").map(String));
    return `/new-site/${wizard}/brief`;
  });
}
