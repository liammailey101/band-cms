import { createHash, randomBytes } from "node:crypto";
import { eq, gt, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { analyticsActions, analyticsDays, analyticsPages, analyticsReferrers, analyticsSalts, analyticsSocialVisits, analyticsVisitors, type SocialNetwork } from "../db/schema";
import type { AnalyticsAction } from "./actions";
import { isoSiteDate } from "../content/dates";

/**
 * Site analytics counting (#189, ADR 0009): page views on Plus Sites, counted on the server as each
 * page is served, without cookies or anything stored in the visitor's browser. A visitor is a salted
 * hash of their IP address, browser and the Site, under a random salt that changes every UK day; the
 * hashes and the salt are deleted when the day is over, so only daily totals are kept.
 */

/** What the server knows about one page view. */
export type PageView = {
  siteId: string;
  /** The address asked for, without its query string, such as "/news/2026/hello". */
  path: string;
  /** The visitor's IP address, as the nearest proxy gives it. */
  ip: string;
  userAgent: string;
  /** The Referer header, if any. */
  referrer: string | null;
  /** The Site's own host name, so moving between its pages isn't counted as arriving from elsewhere. */
  host: string;
  /** The Social post and network the visitor followed a link from, if the address says so (src/analytics/actions.ts). */
  social?: { network: SocialNetwork; postId: string } | null;
};

/** Browsers that aren't people: crawlers, link previews, monitors, scripts and headless browsers. */
const NOT_A_PERSON =
  /bot\b|bot\/|crawl|spider|slurp|scrap|archiver|facebookexternalhit|facebookcatalog|meta-externalagent|embedly|preview|whatsapp|telegram|discord|skype|headless|phantom|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|statuscake|curl|wget|python|httpie|http-client|httpclient|okhttp|go-http|java\/|libwww|node-fetch|axios|undici|postman|insomnia/i;

/** Whether a request's headers are those of a person's browser opening a page (not a bot, nor a prefetch the browser may never show). */
export function isPersonViewing(headers: Pick<Headers, "get">) {
  const agent = headers.get("user-agent") ?? "";
  if (!agent || !/^Mozilla\//.test(agent) || NOT_A_PERSON.test(agent)) return false;
  const purpose = `${headers.get("sec-purpose") ?? ""} ${headers.get("purpose") ?? ""} ${headers.get("x-purpose") ?? ""} ${headers.get("x-moz") ?? ""}`.toLowerCase();
  if (purpose.includes("prefetch") || purpose.includes("preview")) return false;
  return headers.get("next-router-prefetch") === null;
}

/** The visitor's hash for one Site on the day `salt` belongs to. Never stored past that day. */
export function visitorHash(salt: string, view: Pick<PageView, "siteId" | "ip" | "userAgent">) {
  return createHash("sha256").update(`${salt}\n${view.siteId}\n${view.ip}\n${view.userAgent}`).digest("base64url");
}

/** Where a view came from: the other website's host name (without "www."), or null when typed, bookmarked or from the Site itself. */
export function referrerSource(referrer: string | null, host: string) {
  if (!referrer) return null;
  let from: URL;
  try {
    from = new URL(referrer);
  } catch {
    return null;
  }
  if (from.protocol !== "http:" && from.protocol !== "https:") return null;
  const name = from.hostname.toLowerCase().replace(/^www\./, "");
  const own = host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "");
  if (!name || name === own) return null;
  return name.slice(0, 253);
}

/** Longest address kept; longer ones are cut, so a stray link can't store much. */
const LONGEST_PATH = 300;

/** The salt this server last used, so most views read none from the database. */
let kept: { day: string; salt: string } | null = null;

/**
 * The salt for `day`, made on the day's first view. Null when the day is already over (a view counted
 * just after midnight, after the next day's salt was made and this one deleted), so it isn't counted
 * under a new salt and its visitor twice. The first time this server sees a day, earlier days' salts
 * and visitor hashes are deleted: by then their totals are in analytics_days for good.
 */
async function saltFor(db: Db, day: string): Promise<string | null> {
  if (kept?.day === day) return kept.salt;
  const [later] = await db.select({ day: analyticsSalts.day }).from(analyticsSalts).where(gt(analyticsSalts.day, day)).limit(1);
  if (later) return null;
  await db.insert(analyticsSalts).values({ day, salt: randomBytes(32).toString("base64url") }).onConflictDoNothing();
  const [row] = await db.select({ salt: analyticsSalts.salt }).from(analyticsSalts).where(eq(analyticsSalts.day, day));
  if (!row) return null;
  await forgetEarlierDays(db, day);
  kept = { day, salt: row.salt };
  return row.salt;
}

/** Forget the salt this server holds, as a restart would (for tests, which empty the database between them). */
export function dropKeptSalt() {
  kept = null;
}

/** Delete every salt and visitor hash from before `today` (a UK date): only daily totals outlive their day. */
export async function forgetEarlierDays(db: Db, today: string) {
  await db.delete(analyticsVisitors).where(lt(analyticsVisitors.day, today));
  await db.delete(analyticsSalts).where(lt(analyticsSalts.day, today));
}

/** The daily sweep (/_jobs/analytics-sweep): forget yesterday's salt and visitor hashes even if no Site has a view today. */
export async function sweepAnalytics(db: Db, now: Date) {
  await forgetEarlierDays(db, isoSiteDate(now));
}

/** Count one page view on its Site's totals for the UK day of `now`. The caller has checked the Site has Plus and the viewer is a person. */
export async function recordPageView(db: Db, view: PageView, now: Date) {
  const day = isoSiteDate(now);
  const salt = await saltFor(db, day);
  if (!salt) return;
  const path = (view.path || "/").slice(0, LONGEST_PATH);
  const source = referrerSource(view.referrer, view.host);
  await db.transaction(async (tx) => {
    const fresh = await tx
      .insert(analyticsVisitors)
      .values({ siteId: view.siteId, day, visitorHash: visitorHash(salt, view) })
      .onConflictDoNothing()
      .returning({ day: analyticsVisitors.day });
    const newVisitor = fresh.length;
    await tx
      .insert(analyticsDays)
      .values({ siteId: view.siteId, day, pageViews: 1, visitors: newVisitor })
      .onConflictDoUpdate({
        target: [analyticsDays.siteId, analyticsDays.day],
        set: { pageViews: sql`${analyticsDays.pageViews} + 1`, visitors: sql`${analyticsDays.visitors} + ${newVisitor}` },
      });
    await tx
      .insert(analyticsPages)
      .values({ siteId: view.siteId, day, path, views: 1 })
      .onConflictDoUpdate({ target: [analyticsPages.siteId, analyticsPages.day, analyticsPages.path], set: { views: sql`${analyticsPages.views} + 1` } });
    // A visit from a Social post counts once a day per visitor, post and network, however often they reload.
    if (view.social && (await firstToday(tx, view.siteId, day, salt, view, `social\n${view.social.network}\n${view.social.postId}`))) {
      await recordSocialVisit(tx, view.siteId, day, view.social);
    }
    if (source) {
      await tx
        .insert(analyticsReferrers)
        .values({ siteId: view.siteId, day, source, views: 1 })
        .onConflictDoUpdate({ target: [analyticsReferrers.siteId, analyticsReferrers.day, analyticsReferrers.source], set: { views: sql`${analyticsReferrers.views} + 1` } });
    }
  });
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Count a visit from a Social post's link, if the post is one of the Site's Artist's (a made-up or other Artist's id counts nothing). */
async function recordSocialVisit(tx: Tx, siteId: string, day: string, social: { network: SocialNetwork; postId: string }) {
  await tx.execute(sql`
    insert into ${analyticsSocialVisits} (site_id, day, post_id, network, visits)
    select ${siteId}, ${day}, p.id, ${social.network}, 1
    from social_posts p join sites s on s.artist_id = p.artist_id
    where p.id = ${social.postId} and s.id = ${siteId}
    on conflict (site_id, day, post_id, network) do update set visits = ${analyticsSocialVisits.visits} + 1`);
}

/**
 * Whether this is the first time today this visitor did `what` on the Site. Kept as another salted
 * hash beside the day's visitor hashes, and deleted with them when the day is over.
 */
async function firstToday(tx: Pick<Db, "insert">, siteId: string, day: string, salt: string, who: Pick<PageView, "siteId" | "ip" | "userAgent">, what: string) {
  const key = createHash("sha256").update(`${visitorHash(salt, who)}\n${what}`).digest("base64url");
  const fresh = await tx.insert(analyticsVisitors).values({ siteId, day, visitorHash: `${what.split("\n")[0]}:${key}` }).onConflictDoNothing().returning({ day: analyticsVisitors.day });
  return fresh.length > 0;
}

/** What the server knows about a click a browser reported (a `ping`): who, and the link they followed. */
export type Click = Pick<PageView, "siteId" | "ip" | "userAgent"> & { target: string };

/**
 * Count a ticket or Listen click, once a day per visitor and link, so reloading and clicking again
 * (or replaying the ping) doesn't add up. The caller has checked the Site has Plus and the browser is a person's.
 */
export async function recordClick(db: Db, click: Click, action: AnalyticsAction, now: Date) {
  const day = isoSiteDate(now);
  const salt = await saltFor(db, day);
  if (!salt) return;
  if (await firstToday(db, click.siteId, day, salt, click, `click\n${action}\n${click.target.slice(0, 2000)}`)) await recordAction(db, click.siteId, action, now);
}

/** Count one action on its Site's totals for the UK day of `now`. The caller has checked the Site has Plus. */
export async function recordAction(db: Db, siteId: string, action: AnalyticsAction, now: Date) {
  await db
    .insert(analyticsActions)
    .values({ siteId, day: isoSiteDate(now), action, count: 1 })
    .onConflictDoUpdate({ target: [analyticsActions.siteId, analyticsActions.day, analyticsActions.action], set: { count: sql`${analyticsActions.count} + 1` } });
}
