import { isPersonViewing } from "@/analytics/counting";
import { countAction } from "@/analytics/count-action";
import { isAnalyticsAction, type ClickAction } from "@/analytics/actions";
import { getDb } from "@/db/client";
import { siteOfRequest } from "@/fans/fan-request";
import { withRequestLog } from "@/observability/request-log";

const CLICKS: readonly string[] = ["ticket-click", "listen-click"] satisfies ClickAction[];

/** Whether a ping comes from one of this Site's own pages, as browsers say in Ping-From. */
function fromThisSite(request: Request) {
  try {
    return new URL(request.headers.get("ping-from") ?? "").host === request.headers.get("host");
  } catch {
    return false;
  }
}

/**
 * A click counted for Site analytics (#190): browsers send this `ping` (no cookies, no script) when a
 * visitor follows a ticket or Listen link on the Site (src/analytics/actions.ts `clickPing`). Answers
 * 204 whatever happens, so it tells nothing about the Site.
 */
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  return withRequestLog("site.count", request, {}, async () => {
    const { action } = await params;
    if (isAnalyticsAction(action) && CLICKS.includes(action) && fromThisSite(request) && isPersonViewing(request.headers)) {
      const site = await siteOfRequest(request);
      if (site) await countAction(getDb(), site.id, action);
    }
    return new Response(null, { status: 204 });
  });
}
