import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { removeWizardPhoto } from "@/wizard/site-wizards";

type Context = { params: Promise<{ workspace: string; wizard: string; photo: string }> };

/** Take one photo out of the wizard. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, photo } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/photos`, async (signedIn) => {
    await removeWizardPhoto(getDb(), signedIn.staff, wizard, photo);
    return `/new-site/${wizard}/photos`;
  });
}
