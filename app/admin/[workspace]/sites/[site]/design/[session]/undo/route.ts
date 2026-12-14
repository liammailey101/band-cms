import { handleStaffForm } from "@/admin/request-context";
import { undoDesignSteps } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** Go back to just after step `to` (0: before any step), undoing the later steps. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const given = String(form.get("to") ?? "");
    const to = /^\d+$/.test(given) ? Number(given) : NaN;
    const undone = await undoDesignSteps(getDb(), signedIn.staff, site, session, to);
    return `${screen}?undone=${undone}&to=${to}#steps`;
  });
}
