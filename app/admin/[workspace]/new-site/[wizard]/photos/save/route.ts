import { handleStaffForm } from "@/admin/request-context";
import { addWizardPhotos } from "@/wizard/site-wizards";
import { getDb } from "@/db/client";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";

/** Save the wizard's photos step and go on. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/photos`, async (signedIn, form) => {
    const files = form.getAll("photos").filter((value): value is File => typeof value !== "string");
    await addWizardPhotos(getDb(), signedIn.staff, wizard, files);
    return `/new-site/${wizard}/purpose`;
  });
}
