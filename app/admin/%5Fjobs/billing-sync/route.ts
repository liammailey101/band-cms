import { syncAllBilling } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import { getDb } from "@/db/client";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";

/**
 * The daily billing run, on the admin host at /_jobs/billing-sync: every
 * subscribed Workspace's Stripe quantity brought in step with its billable
 * Sites, so free periods that ended start being billed. Without CRON_SECRET
 * set it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.billing_sync", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    return Response.json(await syncAllBilling(getDb(), stripeGateway()));
  });
}
