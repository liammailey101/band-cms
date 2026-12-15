import { syncAllBilling } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import { adminOrigin } from "@/admin/request-context";
import { checkAllStanding } from "@/billing/standing";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";

/**
 * The daily billing run, on the admin host at /_jobs/billing-sync: every
 * subscribed Workspace's Stripe quantity brought in step with its billable
 * Sites, so free periods that ended start being billed; then Workspaces that
 * owe unpaid money are Suspended, and those that don't any more lifted (#273).
 * Without CRON_SECRET
 * set it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.billing_sync", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    const synced = await syncAllBilling(getDb(), stripeGateway());
    const standing = await checkAllStanding(getDb(), { mailer: devMailer(), adminOrigin: adminOrigin(request.headers) });
    return Response.json({ ...synced, ...standing });
  });
}
