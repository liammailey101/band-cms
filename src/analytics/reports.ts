import { and, between, desc, eq, inArray, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { isoSiteDate } from "../content/dates";
import type { Db } from "../db/client";
import { analyticsActions, analyticsDays, analyticsPages, analyticsReferrers, analyticsSocialVisits, artists, sites, type SocialNetwork } from "../db/schema";
import { ANALYTICS_ACTIONS, isAnalyticsAction, type AnalyticsAction } from "./actions";
import { planHasPlus, siteHasPlus } from "../billing/plus-check";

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
  /** How many times visitors did each action in the range (0 for none). */
  actions: Record<AnalyticsAction, number>;
  /** Visits from Social post links in the range, per network (networks with none left out). */
  socialVisits: { network: SocialNetwork; visits: number }[];
};

/** A Site's analytics over `range`, for Staff who may see them (owners, Editors and Designers of its Artist). */
export async function siteAnalytics(db: Db, actor: Actor, siteId: string, range: DayRange): Promise<SiteAnalytics> {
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
    siteHasPlus(db, site.id),
  ]);
  const [actions, socialVisits] = await Promise.all([actionCounts(db, [site.id], range), socialVisitsByNetwork(db, site.id, range)]);
  const byDay = new Map(dayRows.map((row) => [row.day, row]));
  const days = daysOf(range).map((day) => ({ day, pageViews: byDay.get(day)?.pageViews ?? 0, visitors: byDay.get(day)?.visitors ?? 0 }));
  const totals = days.reduce((sum, day) => ({ pageViews: sum.pageViews + day.pageViews, visitors: sum.visitors + day.visitors }), { pageViews: 0, visitors: 0 });
  return { site, range, counting, totals, days, pages, referrers, actions: actions.get(site.id) ?? noActions(), socialVisits };
}

const noActions = () => Object.fromEntries(ANALYTICS_ACTIONS.map((action) => [action, 0])) as Record<AnalyticsAction, number>;

/** Each Site's action counts over the range. */
async function actionCounts(db: Db, siteIds: string[], range: DayRange) {
  const counts = new Map<string, Record<AnalyticsAction, number>>();
  if (siteIds.length === 0) return counts;
  const rows = await db
    .select({ siteId: analyticsActions.siteId, action: analyticsActions.action, count: sql<number>`sum(${analyticsActions.count})::int` })
    .from(analyticsActions)
    .where(and(inArray(analyticsActions.siteId, siteIds), between(analyticsActions.day, range.from, range.to)))
    .groupBy(analyticsActions.siteId, analyticsActions.action);
  for (const row of rows) {
    if (!isAnalyticsAction(row.action)) continue;
    const site = counts.get(row.siteId) ?? noActions();
    site[row.action] = row.count;
    counts.set(row.siteId, site);
  }
  return counts;
}

async function socialVisitsByNetwork(db: Db, siteId: string, range: DayRange) {
  const visits = sql<number>`sum(${analyticsSocialVisits.visits})::int`;
  return db
    .select({ network: analyticsSocialVisits.network, visits })
    .from(analyticsSocialVisits)
    .where(and(eq(analyticsSocialVisits.siteId, siteId), between(analyticsSocialVisits.day, range.from, range.to)))
    .groupBy(analyticsSocialVisits.network)
    .orderBy(desc(visits), analyticsSocialVisits.network);
}

/** What the Workspace analytics screen sorts its Sites by: a total, or the Site's name. */
export const WORKSPACE_SORTS = ["site", "visitors", "pageViews", "socialVisits", ...ANALYTICS_ACTIONS] as const;
export type WorkspaceSort = (typeof WORKSPACE_SORTS)[number];

/** How the Workspace analytics screen sorts its Sites. */
export type WorkspaceSortChoice = { by: WorkspaceSort; descending: boolean };

/** Totals over a range: one Site's, or all of them added up. */
export type AnalyticsTotals = { visitors: number; pageViews: number; socialVisits: number; actions: Record<AnalyticsAction, number> };

/** One Plus Site's totals over a range, on the Workspace analytics screen. */
export type WorkspaceSiteRow = AnalyticsTotals & { id: string; name: string; artistName: string };

/** One total, by the column that shows it. */
export function totalFor(totals: AnalyticsTotals, column: Exclude<WorkspaceSort, "site">) {
  return column === "visitors" || column === "pageViews" || column === "socialVisits" ? totals[column] : totals.actions[column];
}

/**
 * Every Plus Site of the Workspace side by side over `range`, sorted, with their totals (#190). Owners
 * only: it covers every Artist.
 */
export async function workspaceAnalytics(db: Db, actor: Actor, range: DayRange, sort: WorkspaceSortChoice) {
  if (!actor.isOwner) throw new WorkspaceError("not-permitted");
  const all = await db
    .select({ id: sites.id, name: sites.name, artistName: artists.name, plan: sites.plan })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .where(eq(artists.workspaceId, actor.workspaceId));
  const plus = all.filter((site) => planHasPlus(site.plan));
  const ids = plus.map((site) => site.id);
  const inRange = (day: AnyPgColumn) => between(day, range.from, range.to);
  const [dayTotals, social, actions] = await Promise.all([
    ids.length === 0
      ? []
      : db
          .select({ siteId: analyticsDays.siteId, visitors: sql<number>`sum(${analyticsDays.visitors})::int`, pageViews: sql<number>`sum(${analyticsDays.pageViews})::int` })
          .from(analyticsDays)
          .where(and(inArray(analyticsDays.siteId, ids), inRange(analyticsDays.day)))
          .groupBy(analyticsDays.siteId),
    ids.length === 0
      ? []
      : db
          .select({ siteId: analyticsSocialVisits.siteId, visits: sql<number>`sum(${analyticsSocialVisits.visits})::int` })
          .from(analyticsSocialVisits)
          .where(and(inArray(analyticsSocialVisits.siteId, ids), inRange(analyticsSocialVisits.day)))
          .groupBy(analyticsSocialVisits.siteId),
    actionCounts(db, ids, range),
  ]);
  const daysBySite = new Map(dayTotals.map((row) => [row.siteId, row]));
  const socialBySite = new Map(social.map((row) => [row.siteId, row.visits]));
  const rows: WorkspaceSiteRow[] = plus.map((site) => {
    const day = daysBySite.get(site.id);
    return {
      id: site.id,
      name: site.name,
      artistName: site.artistName,
      visitors: day?.visitors ?? 0,
      pageViews: day?.pageViews ?? 0,
      socialVisits: socialBySite.get(site.id) ?? 0,
      actions: actions.get(site.id) ?? noActions(),
    };
  });
  rows.sort((a, b) => {
    const byName = `${a.name} ${a.artistName}`.localeCompare(`${b.name} ${b.artistName}`, "en-GB");
    const primary = sort.by === "site" ? byName : totalFor(a, sort.by) - totalFor(b, sort.by);
    // Equal totals go by name, A to Z, whichever way the column is sorted.
    return (sort.descending ? -primary : primary) || byName;
  });
  const totals = rows.reduce<AnalyticsTotals>(
    (sum, row) => ({
      visitors: sum.visitors + row.visitors,
      pageViews: sum.pageViews + row.pageViews,
      socialVisits: sum.socialVisits + row.socialVisits,
      actions: Object.fromEntries(ANALYTICS_ACTIONS.map((action) => [action, sum.actions[action] + row.actions[action]])) as Record<AnalyticsAction, number>,
    }),
    { visitors: 0, pageViews: 0, socialVisits: 0, actions: noActions() },
  );
  return { range, rows, totals };
}

/** The sort a Workspace screen's query asks for: most visitors first unless it says otherwise. */
export function readWorkspaceSort(query: { sort?: string; dir?: string }): WorkspaceSortChoice {
  const by = (WORKSPACE_SORTS as readonly string[]).includes(query.sort ?? "") ? (query.sort as WorkspaceSort) : "visitors";
  return { by, descending: query.dir ? query.dir !== "asc" : by !== "site" };
}
