import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { removeWizardImage } from "@/wizard/inspiration";

type Context = { params: Promise<{ workspace: string; wizard: string; image: string }> };

/** Take one inspiration image out of the wizard. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, image } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/images`, async (signedIn) => {
    await removeWizardImage(getDb(), signedIn.staff, wizard, image);
    return `/new-site/${wizard}/images`;
  });
}
