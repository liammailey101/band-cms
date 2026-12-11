import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { saveSiteRedirects } from "@/sites/site-redirects";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Save the Site's redirects. They are live at once. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/redirects`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await saveSiteRedirects(getDb(), signedIn.staff, site, form);
    return `${screen}?saved=1`;
  });
}
