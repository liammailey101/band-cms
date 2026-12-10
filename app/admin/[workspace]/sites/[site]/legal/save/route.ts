import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { saveLegal } from "@/sites/site-legal";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Save who runs the Site and how to reach them, for its privacy, cookie and accessibility pages. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/legal`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await saveLegal(getDb(), signedIn.staff, site, form);
    return `${screen}?saved=1`;
  });
}
