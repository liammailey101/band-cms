import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { removeWizardLink } from "@/wizard/inspiration";

type Context = { params: Promise<{ workspace: string; wizard: string; link: string }> };

/** Take one site out of the wizard. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, link } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/links`, async (signedIn) => {
    await removeWizardLink(getDb(), signedIn.staff, wizard, link);
    return `/new-site/${wizard}/links`;
  });
}
