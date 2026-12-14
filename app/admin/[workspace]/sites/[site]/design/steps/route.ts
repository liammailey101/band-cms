import { adminOrigin, adminPath, handleOwnerForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { startStepPackPurchase } from "@/ai/creator-purchase";
import { stripeGateway } from "@/billing/gateway";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; site: string }> };

/**
 * Buy a step pack for this Site (#217): off to a Stripe Checkout page for
 * 25 AI steps, then back to the Design with AI screen. Workspace owners only.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design`;
  return handleOwnerForm(request, workspace, `${screen}#creator`, async (owner) => {
    const gateway = stripeGateway();
    if (!gateway) throw new WorkspaceError("billing-not-configured");
    const back = `${adminOrigin(request.headers)}${adminPath(workspace, screen)}`;
    return startStepPackPurchase(getDb(), owner.staff, site, gateway, { successUrl: `${back}?pack=1#creator`, cancelUrl: `${back}#creator` });
  });
}
