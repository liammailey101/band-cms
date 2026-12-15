import { handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { getDb } from "@/db/client";
import { deleteWizard } from "@/wizard/site-wizards";

/** Delete a wizard left part-way, with its photos. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, "/new-site", async (signedIn) => {
    await deleteWizard(getDb(), signedIn.staff, wizard);
    return "/new-site?deleted=1";
  });
}
