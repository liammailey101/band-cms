import { wizardFileResponse } from "@/admin/wizard/wizard-file";
import { wizardImageBytes } from "@/wizard/inspiration";

type Context = { params: Promise<{ workspace: string; wizard: string; image: string }> };

/** An inspiration image in a New Site wizard, for those who may see the wizard. */
export async function GET(_request: Request, { params }: Context) {
  const { workspace, wizard, image } = await params;
  return wizardFileResponse(workspace, (db, staff) => wizardImageBytes(db, staff, wizard, image));
}
