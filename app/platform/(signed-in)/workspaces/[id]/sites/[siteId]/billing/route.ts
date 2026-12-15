import { getDb } from "@/db/client";
import { field, handlePlatformForm } from "@/platform/request-context";
import { setSiteBillingAs, StandardNeedsConfirming } from "@/platform/site-billing";

type Context = { params: Promise<{ id: string; siteId: string }> };

/** Set a Site's free period and Plan. Platform owners only; moving off Plus first shows what stops. */
export async function POST(request: Request, { params }: Context) {
  const { id, siteId } = await params;
  const screen = `/workspaces/${id}/sites/${siteId}`;
  return handlePlatformForm(
    request,
    screen,
    async (actor, form) => {
      const change = { workspaceId: id, siteId, plan: field(form, "plan"), freeUntil: field(form, "freeUntil"), reason: field(form, "reason"), confirmedStandard: field(form, "confirmedStandard") === "1" };
      try {
        await setSiteBillingAs(getDb(), actor, change);
      } catch (error) {
        if (!(error instanceof StandardNeedsConfirming)) throw error;
        return `${screen}?${new URLSearchParams({ confirm: "standard", plan: change.plan, freeUntil: change.freeUntil, reason: change.reason })}`;
      }
      return `${screen}?saved=1`;
    },
    { ownerOnly: true },
  );
}
