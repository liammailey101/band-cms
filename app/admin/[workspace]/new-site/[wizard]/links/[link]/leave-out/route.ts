import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { leaveOutWaitingLink } from "@/wizard/inspiration";

type Context = { params: Promise<{ workspace: string; wizard: string; link: string }> };

/** Carry on without a site Band CMS couldn't capture. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, link } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/links`, async (signedIn) => {
    await leaveOutWaitingLink(getDb(), signedIn.staff, wizard, link);
    return `/new-site/${wizard}/links`;
  });
}
