import { handleStaffForm } from "@/admin/request-context";
import { artistAnswer } from "@/admin/wizard/wizard-forms";
import { saveWizardArtist } from "@/wizard/site-wizards";
import { getDb } from "@/db/client";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";

/** Save the wizard's artist step and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/artist`, async (signedIn, form) => {
    await saveWizardArtist(getDb(), signedIn.staff, wizard, artistAnswer(form));
    return `/new-site/${wizard}/photos`;
  });
}
