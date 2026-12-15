import { handleStaffForm } from "@/admin/request-context";
import { artistAnswer } from "@/admin/wizard/wizard-forms";
import { getDb } from "@/db/client";
import { startWizard } from "@/wizard/site-wizards";

type Context = { params: Promise<{ workspace: string }> };

/** Step 1 of a new New Site wizard: start it, then ask for photos. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleStaffForm(request, workspace, "/new-site/artist", async (signedIn, form) => {
    const id = await startWizard(getDb(), signedIn.staff, artistAnswer(form));
    return `/new-site/${id}/photos`;
  });
}
