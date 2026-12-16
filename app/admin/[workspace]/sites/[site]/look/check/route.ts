import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { checkLook } from "@/ai/look-check";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Opening every Page at two widths can take a minute. */
export const maxDuration = 300;

/** Run the Design check on the Site's current look, such as after editing its CSS by hand (#298). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/look`;
  return handleStaffForm(request, workspace, `${screen}#design-check`, async (signedIn) => {
    const check = await checkLook(getDb(), signedIn.staff, site, designCheckRun(adminOrigin(request.headers)));
    return `${screen}?checked=${check.state}#design-check`;
  });
}
