import { wizardFileResponse } from "@/admin/wizard/wizard-file";
import { wizardPhotoBytes } from "@/wizard/site-wizards";

type Context = { params: Promise<{ workspace: string; wizard: string; photo: string }> };

/** A photo given in a New Site wizard, for those who may see the wizard. */
export async function GET(_request: Request, { params }: Context) {
  const { workspace, wizard, photo } = await params;
  return wizardFileResponse(workspace, (db, staff) => wizardPhotoBytes(db, staff, wizard, photo));
}
