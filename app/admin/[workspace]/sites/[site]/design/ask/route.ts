import { adminOrigin, adminPath, field, handleStaffForm } from "@/admin/request-context";
import { askOwnersToBuy } from "@/ai/creator-purchase";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";

type Context = { params: Promise<{ workspace: string; site: string }> };

/**
 * A Designer asks the Workspace's owners to pay for the AI site creator on
 * this Site (#215), or for a step pack (#217, `buying=steps`): each owner is
 * emailed a link to this screen, at the brief whose direction the Designer
 * wants built when asked from one.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleStaffForm(request, workspace, `${screen}#creator`, async ({ staff }, form) => {
    const session = field(form, "session");
    const at = /^[0-9a-f-]{36}$/.test(session) ? `?session=${session}#design-${session}` : "#creator";
    const link = `${adminOrigin(request.headers)}${adminPath(workspace, screen)}${at}`;
    const buying = field(form, "buying") === "steps" ? "steps" : "creator";
    const owners = await askOwnersToBuy(getDb(), devMailer(), staff, site, { buying, link });
    return `${screen}?asked=${owners}#creator`;
  });
}
