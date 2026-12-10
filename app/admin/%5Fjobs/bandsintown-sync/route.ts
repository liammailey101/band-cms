import { syncAllBandsintown } from "@/content/bandsintown";
import { getDb } from "@/db/client";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";

/** Every Artist's Bandsintown sync runs at most this long; later ones wait for the next run. */
export const maxDuration = 300;

/**
 * The scheduled Bandsintown sync, on the admin host at /_jobs/bandsintown-sync:
 * called every few hours by the host's scheduler (or `npm run jobs:bandsintown`
 * locally). Without CRON_SECRET set it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.bandsintown_sync", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    return Response.json(await syncAllBandsintown(getDb()));
  });
}
