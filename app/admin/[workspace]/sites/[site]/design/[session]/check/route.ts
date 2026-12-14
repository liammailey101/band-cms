import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { checkDesignAgain } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** Opening every Page at two widths can take a minute. */
export const maxDuration = 300;

/** Check the built Site for accessibility again, such as after fixing what was found by hand (#213). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}#design-check`, async (signedIn) => {
    const check = await checkDesignAgain(getDb(), signedIn.staff, site, session, designCheckRun(adminOrigin(request.headers)));
    return `${screen}?checked=${check.state}#design-check`;
  });
}
