import { startCheckout } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import { adminOrigin, adminPath, handleOwnerForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Go to Stripe Checkout to add payment details. Workspace owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/billing", async (owner) => {
    const gateway = stripeGateway();
    if (!gateway) throw new WorkspaceError("billing-not-configured");
    const screen = `${adminOrigin(request.headers)}${adminPath(workspace, "/billing")}`;
    return startCheckout(getDb(), owner.workspace.id, gateway, { successUrl: `${screen}?added=1`, cancelUrl: screen });
  });
}
