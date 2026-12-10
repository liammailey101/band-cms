import { chooseBillingInterval } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import type { BillingInterval } from "@/billing/pricing";
import { field, handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Pay monthly or yearly. Workspace owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/billing", async (owner, form) => {
    await chooseBillingInterval(getDb(), owner.workspace.id, field(form, "interval") as BillingInterval, stripeGateway());
    return "/billing?interval=1";
  });
}
