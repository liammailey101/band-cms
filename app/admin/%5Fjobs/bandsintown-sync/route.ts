import { timingSafeEqual } from "node:crypto";
import { syncAllBandsintown } from "@/content/bandsintown";
import { getDb } from "@/db/client";
import { withRequestLog } from "@/observability/request-log";

/** Every Artist's Bandsintown sync runs at most this long; later ones wait for the next run. */
export const maxDuration = 300;

/** Whether the request carries the scheduler's secret (`Authorization: Bearer <CRON_SECRET>`, as Vercel Cron sends). */
function fromScheduler(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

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
