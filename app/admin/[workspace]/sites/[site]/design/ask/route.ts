import { adminOrigin, adminPath, handleStaffForm } from "@/admin/request-context";
import { askOwnersToBuyCreator } from "@/ai/creator-purchase";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** A Designer asks the Workspace's owners to pay for the AI site creator on this Site (#215): each owner is emailed a link to this screen. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleStaffForm(request, workspace, `${screen}#creator`, async ({ staff }) => {
    const link = `${adminOrigin(request.headers)}${adminPath(workspace, screen)}#creator`;
    const owners = await askOwnersToBuyCreator(getDb(), devMailer(), staff, site, { link });
    return `${screen}?asked=${owners}#creator`;
  });
}
