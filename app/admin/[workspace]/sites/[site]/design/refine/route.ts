import { handleStaffForm } from "@/admin/request-context";
import { startRefiningSite } from "@/ai/design-sessions";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Start refining the Site as it is, with the Pro Plan's steps (#216), and go to the Refine with AI screen. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleStaffForm(request, workspace, `${screen}#creator`, async ({ staff }) => {
    const sessionId = await startRefiningSite(getDb(), staff, site);
    return `${screen}/${sessionId}`;
  });
}
