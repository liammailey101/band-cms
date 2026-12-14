import { adminOrigin, adminPath, field, handleOwnerForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { startCreatorPurchase } from "@/ai/creator-purchase";
import { stripeGateway } from "@/billing/gateway";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string }> };

/**
 * Pay £149 for the AI site creator on this Site (#215): off to a Stripe
 * Checkout page, then back to the Design with AI screen, at the brief whose
 * direction is to be built. Workspace owners only.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleOwnerForm(request, workspace, `${screen}#creator`, async (owner, form) => {
    const gateway = stripeGateway();
    if (!gateway) throw new WorkspaceError("billing-not-configured");
    const session = field(form, "session");
    const back = `${adminOrigin(request.headers)}${adminPath(workspace, screen)}`;
    const at = /^[0-9a-f-]{36}$/.test(session) ? `&session=${session}#design-${session}` : "#creator";
    return startCreatorPurchase(getDb(), owner.staff, site, gateway, { successUrl: `${back}?paid=1${at}`, cancelUrl: `${back}${at.replace("&", "?")}` });
  });
}
