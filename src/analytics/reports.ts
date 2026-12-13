import { and, between, desc, eq, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { isoSiteDate } from "../content/dates";
import type { Db } from "../db/client";
import { analyticsDays, analyticsPages, analyticsReferrers, artists, sites } from "../db/schema";
import { countsVisits } from "./plus";

/** A span of whole UK days, both ends included, as "2026-12-10" dates. */
export type DayRange = { from: string; to: string };

/** Ranges offered as one-click choices on the analytics screen, by how many days they cover (today included). */
export const RANGE_PRESETS = [
  { days: 7, label: "Last 7 days" },
  { days: 28, label: "Last 28 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
] as const;

/** The longest range one screen shows: two years of days. */
const LONGEST_RANGE_DAYS = 731;

/** How many rows the top Pages and other-website lists show. */
const TOP_ROWS = 20;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The date `days` days after (or before, if negative) a "2026-12-10" date. */
export function addDays(day: string, days: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function isRealDay(value: string | undefined): value is string {
  return !!value && DAY.test(value) && addDays(value, 0) === value;
}

/**
 * The range a screen's query asks for: `from` and `to` dates, else `days` back from today, else the
 * last 28 days. Dates in the future end today; a range given backwards is turned round; one longer
 * than two years keeps its end.
 */
export function readDayRange(query: { from?: string; to?: string; days?: string }, now: Date): DayRange {
  const today = isoSiteDate(now);
  if (isRealDay(query.from) && isRealDay(query.to)) {
    let [from, to] = query.from <= query.to ? [query.from, query.to] : [query.to, query.from];
    if (to > today) to = today;
    if (from > to) from = to;
    if (from < addDays(to, -(LONGEST_RANGE_DAYS - 1))) from = addDays(to, -(LONGEST_RANGE_DAYS - 1));
    return { from, to };
  }
  const preset = RANGE_PRESETS.find((p) => String(p.days) === query.days)?.days ?? 28;
  return { from: addDays(today, -(preset - 1)), to: today };
}

/** Every day of a range, in order. */
export function daysOf(range: DayRange) {
  const days: string[] = [];
  for (let day = range.from; day <= range.to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** What the analytics screen shows for one Site over a range. */
export type SiteAnalytics = {
  site: { id: string; name: string; artistId: string; artistName: string };
  range: DayRange;
  /** Whether visits are being counted now (the Site has Plus); past counts are shown either way. */
  counting: boolean;
  totals: { pageViews: number; visitors: number };
  /** One row per day of the range, days without visits included. */
  days: { day: string; pageViews: number; visitors: number }[];
  pages: { path: string; views: number }[];
  referrers: { source: string; views: number }[];
};

/** A Site's analytics over `range`, for Staff who may see them (owners, Editors and Designers of its Artist). */
export async function siteAnalytics(db: Db, actor: Actor, siteId: string, range: DayRange, now: Date): Promise<SiteAnalytics> {
  if (!isUuid(siteId)) throw new WorkspaceError("site-not-found");
  const [site] = await db
    .select({ id: sites.id, name: sites.name, artistId: sites.artistId, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, actor.workspaceId)));
  if (!site) throw new WorkspaceError("site-not-found");
  await requireOnArtist(db, actor, site.artistId, "view-analytics");

  const views = sql<number>`sum(views)::int`;
  const [dayRows, pages, referrers, counting] = await Promise.all([
    db
      .select({ day: analyticsDays.day, pageViews: analyticsDays.pageViews, visitors: analyticsDays.visitors })
      .from(analyticsDays)
      .where(and(eq(analyticsDays.siteId, site.id), between(analyticsDays.day, range.from, range.to))),
    db
      .select({ path: analyticsPages.path, views })
      .from(analyticsPages)
      .where(and(eq(analyticsPages.siteId, site.id), between(analyticsPages.day, range.from, range.to)))
      .groupBy(analyticsPages.path)
      .orderBy(desc(views), analyticsPages.path)
      .limit(TOP_ROWS),
    db
      .select({ source: analyticsReferrers.source, views })
      .from(analyticsReferrers)
      .where(and(eq(analyticsReferrers.siteId, site.id), between(analyticsReferrers.day, range.from, range.to)))
      .groupBy(analyticsReferrers.source)
      .orderBy(desc(views), analyticsReferrers.source)
      .limit(TOP_ROWS),
    countsVisits(db, site.id, now),
  ]);
  const byDay = new Map(dayRows.map((row) => [row.day, row]));
  const days = daysOf(range).map((day) => ({ day, pageViews: byDay.get(day)?.pageViews ?? 0, visitors: byDay.get(day)?.visitors ?? 0 }));
  const totals = days.reduce((sum, day) => ({ pageViews: sum.pageViews + day.pageViews, visitors: sum.visitors + day.visitors }), { pageViews: 0, visitors: 0 });
  return { site, range, counting, totals, days, pages, referrers };
}
