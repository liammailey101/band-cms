import type { SocialNetwork } from "../db/schema";

/**
 * What Site analytics counts visitors doing (#190), besides viewing pages. Fan club joins, mailing list
 * sign-ups and Enquiries are counted on the server as they happen; ticket and Listen clicks are counted
 * by the link's `ping` (`clickPing`), which browsers send without cookies as the visitor leaves.
 */
export const ANALYTICS_ACTIONS = ["fan-club-join", "mailing-list-sign-up", "enquiry", "ticket-click", "listen-click"] as const;
export type AnalyticsAction = (typeof ANALYTICS_ACTIONS)[number];

/** What each action is called on analytics screens. */
export const ACTION_LABELS: Record<AnalyticsAction, string> = {
  "fan-club-join": "Fan club joins",
  "mailing-list-sign-up": "Mailing list sign-ups",
  enquiry: "Enquiries sent",
  "ticket-click": "Ticket clicks",
  "listen-click": "Listen clicks",
};

export const isAnalyticsAction = (value: string): value is AnalyticsAction => (ANALYTICS_ACTIONS as readonly string[]).includes(value);

/** The clicks a link can count, and the Site address its ping goes to. */
export type ClickAction = Extract<AnalyticsAction, "ticket-click" | "listen-click">;
export const CLICK_PING_PREFIX = "/_count/";
export const clickPing = (action: ClickAction) => `${CLICK_PING_PREFIX}${action}`;

/**
 * The query parameter on a Social post's link that says which post and network a visit came from,
 * such as `?bc_social=facebook.<post id>`. Instagram captions carry no link, so only the others.
 */
export const SOCIAL_PARAMETER = "bc_social";

/** A Social post's link with its marker added for one network. */
export function socialLink(link: string, network: SocialNetwork, postId: string) {
  const url = new URL(link);
  url.searchParams.set(SOCIAL_PARAMETER, `${network}.${postId}`);
  return url.toString();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NETWORKS: readonly SocialNetwork[] = ["facebook", "instagram", "tiktok"];

/** Which Social post and network a page's query says the visitor came from; null when none or not well formed. */
export function socialSource(search: string): { network: SocialNetwork; postId: string } | null {
  const value = new URLSearchParams(search).get(SOCIAL_PARAMETER);
  if (!value) return null;
  const dot = value.indexOf(".");
  const network = value.slice(0, dot) as SocialNetwork;
  const postId = value.slice(dot + 1).toLowerCase();
  return dot > 0 && NETWORKS.includes(network) && UUID.test(postId) ? { network, postId } : null;
}
