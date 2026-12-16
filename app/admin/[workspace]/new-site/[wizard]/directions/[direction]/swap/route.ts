import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { swapSiteWireframe } from "@/wizard/wizard-directions";

type Context = { params: Promise<{ workspace: string; wizard: string; direction: string }> };

/** A copy of one direction on another Site wireframe (counts as a mix). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, direction } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/directions`, async (signedIn, form) => {
    await swapSiteWireframe(getDb(), signedIn.staff, wizard, direction, field(form, "siteWireframe"));
    return `/new-site/${wizard}/directions`;
  });
}
