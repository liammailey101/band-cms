import { stripeGateway } from "@/billing/gateway";
import { planHasPlus, setSitePlan, siteForPlan } from "@/billing/plan";
import { field, handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/**
 * Put a Site on a Plan. Workspace owners only. Moving from Plus or Pro to Standard
 * goes first to a screen listing what will stop, which posts back with confirm.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/billing#sites", async (owner, form) => {
    const db = getDb();
    const siteId = field(form, "site");
    const plan = field(form, "plan");
    const site = await siteForPlan(db, owner.workspace.id, siteId);
    if (planHasPlus(site.plan) && plan === "standard" && field(form, "confirm") !== "1") return `/billing/sites/${site.id}/standard`;
    await setSitePlan(db, owner.workspace.id, siteId, plan, stripeGateway());
    return "/billing?plan=1#sites";
  });
}
