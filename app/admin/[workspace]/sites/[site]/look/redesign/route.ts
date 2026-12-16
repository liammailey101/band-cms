import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { startRedesign } from "@/wizard/redesign";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Redesign the Site with the New Site wizard (#301): start one, or carry on the open one, at What the Site is for. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  return handleStaffForm(request, workspace, `/sites/${encodeURIComponent(site)}/look`, async ({ staff }) => {
    const wizardId = await startRedesign(getDb(), staff, site);
    return `/new-site/${wizardId}/purpose`;
  });
}
