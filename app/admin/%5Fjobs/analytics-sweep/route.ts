import { sweepAnalytics } from "@/analytics/counting";
import { getDb } from "@/db/client";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";

/**
 * The daily Site analytics sweep, on the admin host at /_jobs/analytics-sweep, run just after midnight
 * UK time: yesterday's salt and visitor hashes are deleted even if no Site has had a view yet today.
 * Without CRON_SECRET set it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.analytics_sweep", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    await sweepAnalytics(getDb(), new Date());
    return Response.json({ swept: true });
  });
}
