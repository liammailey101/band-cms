import { handleBillingEvent } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import { adminOrigin } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { log } from "@/observability/log";
import { withRequestLog } from "@/observability/request-log";

/**
 * Stripe's webhook, on the admin host at /_stripe/webhook: Checkout
 * finished, subscriptions changed. Only calls signed with
 * STRIPE_WEBHOOK_SECRET are acted on; without Stripe set up it answers not found.
 */
export async function POST(request: Request) {
  return withRequestLog("billing.webhook", request, {}, async () => {
    const gateway = stripeGateway();
    if (!gateway) return new Response("Not found", { status: 404 });
    const body = await request.text();
    let event;
    try {
      event = gateway.parseEvent(body, request.headers.get("stripe-signature") ?? "");
    } catch (error) {
      log.warn("billing.webhook_refused", { reason: error instanceof Error ? error.name : "unknown" });
      return new Response("Bad signature", { status: 400 });
    }
    await handleBillingEvent(getDb(), event, { mailer: devMailer(), adminOrigin: adminOrigin(request.headers) });
    return Response.json({ received: true });
  });
}
