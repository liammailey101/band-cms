import { handleStaffForm } from "@/admin/request-context";
import { buildFromDirection } from "@/ai/design-sessions";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string; direction: string }> };

/** Build the Site's Drafts and an unpublished Theme version from a Design direction. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session, direction } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleStaffForm(request, workspace, `${screen}?session=${encodeURIComponent(session)}`, async (signedIn) => {
    const built = await buildFromDirection(getDb(), signedIn.staff, site, session, direction);
    return `${screen}?session=${session}&built=${built.made + built.changed}#design-${session}`;
  });
}
