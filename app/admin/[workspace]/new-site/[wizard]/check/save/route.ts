import { handleStaffForm } from "@/admin/request-context";
import type { WizardRouteContext } from "@/admin/wizard/wizard-forms";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { confirmWizardAnswers } from "@/wizard/site-wizards";

/** Confirm the answers and go on to the Design directions; a required step left unanswered sends the Designer straight to it, saying so. */
export async function POST(request: Request, { params }: WizardRouteContext) {
  const { workspace, wizard } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/check`, async (signedIn) => {
    try {
      await confirmWizardAnswers(getDb(), signedIn.staff, wizard);
    } catch (error) {
      if (error instanceof WorkspaceError && error.code === "wizard-step-missing" && error.field) {
        return `/new-site/${wizard}/${error.field}?error=wizard-step-missing&field=${error.field}`;
      }
      throw error;
    }
    return `/new-site/${wizard}/directions`;
  });
}
