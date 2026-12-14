import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { undoDesignSteps } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** Checking what was put back for accessibility can take a minute. */
export const maxDuration = 300;

/** Go back to just after step `to` (0: before any step), undoing the later steps, then check the Site again. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const given = String(form.get("to") ?? "");
    const to = /^\d+$/.test(given) ? Number(given) : NaN;
    const undone = await undoDesignSteps(getDb(), signedIn.staff, site, session, to, { check: designCheckRun(adminOrigin(request.headers)) });
    return `${screen}?undone=${undone}&to=${to}#steps`;
  });
}
