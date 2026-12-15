import { field, handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { getDb } from "@/db/client";
import { addWizardImage } from "@/wizard/inspiration";

/** Add one image the Designer likes, with its note and tags, and come back to add another. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/images`, async (signedIn, form) => {
    const file = form.get("image");
    const tags = form.getAll("tags").filter((value): value is string => typeof value === "string");
    await addWizardImage(getDb(), signedIn.staff, wizard, { file: typeof file === "string" ? null : file, note: field(form, "note"), tags });
    return `/new-site/${wizard}/images?added=1`;
  });
}
