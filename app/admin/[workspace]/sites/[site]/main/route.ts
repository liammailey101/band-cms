import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { setMainSite } from "@/sites/main-site";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Make the Site its Artist's Main Site. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/settings`;
  return handleStaffForm(request, workspace, screen, async (signedIn) => {
    await setMainSite(getDb(), signedIn.staff, site);
    return `${screen}?main=1`;
  });
}
