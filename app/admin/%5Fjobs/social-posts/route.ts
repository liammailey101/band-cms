import { socialDeps } from "@/admin/social-on-publish";
import { getDb } from "@/db/client";
import { fromScheduler } from "@/jobs/scheduler";
import { withRequestLog } from "@/observability/request-log";
import { requestOrigin } from "@/routing/http";
import { sendDueSocialPosts } from "@/social/posts";

export const maxDuration = 300;

/**
 * Scheduled Social posts, on the admin host at /_jobs/social-posts: called
 * every few minutes by the host's scheduler (or `npm run jobs:social` locally)
 * to send the posts whose time has come, each once. Without CRON_SECRET set
 * it answers not found.
 */
export async function GET(request: Request) {
  return withRequestLog("job.social_posts", request, {}, async () => {
    if (!fromScheduler(request)) return new Response("Not found", { status: 404 });
    return Response.json(await sendDueSocialPosts(getDb(), requestOrigin(request.headers), socialDeps()));
  });
}
