import { isPersonViewing } from "@/analytics/counting";
import { countClick } from "@/analytics/count-action";
import type { ClickAction } from "@/analytics/actions";
import { getDb } from "@/db/client";
import { siteOfRequest } from "@/fans/fan-request";
import { withRequestLog } from "@/observability/request-log";
import { clientIp } from "@/security/client-ip";

const CLICKS: readonly string[] = ["ticket-click", "listen-click"] satisfies ClickAction[];

const hostOf = (address: string | null) => {
  try {
    return address ? new URL(address).host : null;
  } catch {
    return "";
  }
};

/**
 * Whether a ping looks like a browser's from one of this Site's pages. Every ping names the link it
 * followed (Ping-To). Browsers leave out Ping-From for a link to another site from an HTTPS page, which
 * ticket and Listen links always are, so the page is checked where the browser says it: Ping-From,
 * Origin or Sec-Fetch-Site. Any of them pointing elsewhere refuses it.
 */
function fromThisSite(request: Request) {
  const host = request.headers.get("host");
  if (!request.headers.get("ping-to")) return false;
  const from = hostOf(request.headers.get("ping-from"));
  const origin = hostOf(request.headers.get("origin"));
  const fetchSite = request.headers.get("sec-fetch-site");
  if (from !== null && from !== host) return false;
  if (origin !== null && origin !== host) return false;
  return fetchSite === null || fetchSite === "same-origin";
}

/**
 * A click counted for Site analytics (#190): browsers send this `ping` (no script) when a visitor
 * follows a ticket or Listen link on the Site (src/analytics/actions.ts `clickPing`). Each counts once
 * a day per visitor and link. Answers 204 whatever happens, so it tells nothing about the Site.
 */
export async function POST(request: Request, { params }: { params: Promise<{ action: string }> }) {
  return withRequestLog("site.count", request, {}, async () => {
    const { action } = await params;
    if (CLICKS.includes(action) && fromThisSite(request) && isPersonViewing(request.headers)) {
      const site = await siteOfRequest(request);
      const click = { ip: clientIp(request.headers), userAgent: request.headers.get("user-agent") ?? "", target: request.headers.get("ping-to") ?? "" };
      if (site) await countClick(getDb(), { siteId: site.id, ...click }, action as ClickAction);
    }
    return new Response(null, { status: 204 });
  });
}
