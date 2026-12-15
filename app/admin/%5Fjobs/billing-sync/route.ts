import { syncAllBilling } from "@/billing/billing";
import { stripeGateway } from "@/billing/gateway";
import { adminOrigin } from "@/admin/request-context";
import { closeAndDeleteDue } from "@/billing/closing";
import { checkAllStanding } from "@/billing/standing";
import { mediaStorage } from "@/media/storage";
import { getDb } from "@/db/client";
import { log } from "@/observability/log";
import { snapshotMrr } from "@/platform/business-numbers";
import { devMailer } from "@/email/dev-mailer";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";

/**
 * The daily billing run, on the admin host at /_jobs/billing-sync: every
 * subscribed Workspace's Stripe quantity brought in step with its billable
 * Sites, so free periods that ended start being billed; then Workspaces that
 * owe unpaid money are Suspended, and those that don't any more lifted (#273);
 * then Workspaces Suspended for 6 months are warned and closed, and those
 * closed 90 days ago deleted for good (#274); and this month's MRR kept for
 * the business numbers (#278).
 * Without CRON_SECRET
 * set it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.billing_sync", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    const synced = await syncAllBilling(getDb(), stripeGateway());
    const emails = { mailer: devMailer(), adminOrigin: adminOrigin(request.headers) };
    const standing = await checkAllStanding(getDb(), emails);
    const closing = await closeAndDeleteDue(getDb(), mediaStorage(), { ...emails, gateway: stripeGateway() });
    // Kept apart: a failed snapshot mustn't fail (and so retry) the billing work above.
    const mrrPence = await snapshotMrr(getDb()).then(
      (mrr) => mrr.mrrPence,
      (error) => (log.error("business.mrr_snapshot_failed", error), null),
    );
    return Response.json({ ...synced, ...standing, ...closing, mrrPence });
  });
}
