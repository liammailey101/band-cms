import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { openSiteFrame } from "@/page-builder/page-builder";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Open the Site's Site frame in the builder, making it the first time. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  return handleStaffForm(request, workspace, `/sites/${encodeURIComponent(site)}/layouts`, async (signedIn) => {
    const frame = await openSiteFrame(getDb(), signedIn.staff, site);
    return `/pages/${frame.id}`;
  });
}
