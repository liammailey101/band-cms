import { handleStaffForm } from "@/admin/request-context";
import { answerProfileProposal } from "@/ai/design-steps";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** Accept (saving it, live) or decline the Artist profile text a step proposed (#214). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design/${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, `${screen}#steps`, async (signedIn, form) => {
    const given = String(form.get("step") ?? "");
    const number = /^\d+$/.test(given) ? Number(given) : NaN;
    const accept = form.get("answer") === "accept";
    await answerProfileProposal(getDb(), signedIn.staff, site, session, number, accept);
    return `${screen}?profile=${accept ? "accepted" : "declined"}#step-${number}`;
  });
}
