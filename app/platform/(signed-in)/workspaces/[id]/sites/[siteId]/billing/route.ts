import { getDb } from "@/db/client";
import { field, handlePlatformForm } from "@/platform/request-context";
import { setSiteBillingAs } from "@/platform/site-billing";

type Context = { params: Promise<{ id: string; siteId: string }> };

/** Set a Site's free period and Plan. Platform owners only. A refusal keeps the Plan and date typed (not the reason, which stays out of addresses). */
export async function POST(request: Request, { params }: Context) {
  const { id, siteId } = await params;
  const screen = `/workspaces/${id}/sites/${siteId}`;
  return handlePlatformForm(
    request,
    screen,
    async (actor, form) => {
      const changed = await setSiteBillingAs(getDb(), actor, {
        workspaceId: id,
        siteId,
        plan: field(form, "plan"),
        freeUntil: field(form, "freeUntil"),
        reason: field(form, "reason"),
        confirmedStandard: field(form, "confirmedStandard") === "yes",
      });
      return `${screen}?${changed ? "saved=1" : "unchanged=1"}`;
    },
    { ownerOnly: true, keep: ["plan", "freeUntil"] },
  );
}
