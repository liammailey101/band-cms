import { getDb } from "@/db/client";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";
import { instagramFeedGateway, refreshAllSocialFeeds } from "@/social/feed";

export const maxDuration = 300;

/**
 * The Social feed refresh, on the admin host at /_jobs/social-feed: called
 * every few hours by the host's scheduler (or `npm run jobs:social-feed` locally) to
 * copy each Artist's latest Instagram posts. Without CRON_SECRET set it
 * answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.social_feed", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    return Response.json(await refreshAllSocialFeeds(getDb(), instagramFeedGateway()));
  });
}
