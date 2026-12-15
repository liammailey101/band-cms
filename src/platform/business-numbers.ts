import { and, asc, eq, gt, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { billedSite } from "../billing/billed-site";
import { AI_CREATOR_PENCE, quote, STEP_PACK_PENCE, type BilledSites } from "../billing/pricing";
import type { Db } from "../db/client";
import { aiPurchases, artists, billingAccounts, mrrSnapshots, platformLog, sites, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { aiSpendFor, monthOf, type Month } from "./ai-spend";

/**
 * Business numbers (#278), for Platform owners: ex-VAT, worked out from
 * Band CMS's own records, not from Stripe. Monthly recurring revenue now and
 * as it stood at the end of each of the last 12 months (`mrr_snapshots`,
 * written by the daily billing run), billed Sites by Plan, free Sites,
 * Workspaces new / Suspended / Closed, one-off AI income and AI spend.
 */

/** Stripe statuses of a subscription that is paying (or about to, or retrying). */
const PAYING: readonly string[] = ["active", "trialing", "past_due"];
const DAY_MS = 24 * 60 * 60 * 1000;

const noSites = (): BilledSites => ({ standard: 0, plus: 0, pro: 0 });

/**
 * MRR now: every open, unsuspended Workspace with a paying subscription, at
 * its own volume discount, yearly bills as a twelfth. Billed Sites by Plan
 * count every open Workspace's billed Sites, paying yet or not. Workspaces
 * past the priced limit are on a custom price and left out of MRR (counted).
 */
export async function currentMrr(db: Db, now = new Date()) {
  const rows = await db
    .select({
      workspaceId: workspaces.id,
      suspended: sql<boolean>`${workspaces.suspendedAt} is not null`,
      status: billingAccounts.status,
      interval: billingAccounts.interval,
      plan: sites.plan,
      n: sql<number>`count(*)::int`,
    })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(and(isNull(workspaces.closedAt), billedSite(now)))
    .groupBy(workspaces.id, billingAccounts.status, billingAccounts.interval, sites.plan);
  const billed = noSites();
  const paying = new Map<string, { sites: BilledSites; interval: "month" | "year" }>();
  for (const row of rows) {
    billed[row.plan] += row.n;
    if (row.suspended || !row.status || !PAYING.includes(row.status)) continue;
    const workspace = paying.get(row.workspaceId) ?? { sites: noSites(), interval: row.interval ?? "month" };
    workspace.sites[row.plan] += row.n;
    paying.set(row.workspaceId, workspace);
  }
  let mrrPence = 0;
  let customPriced = 0;
  for (const { sites: counted, interval } of paying.values()) {
    const priced = quote(counted, interval);
    if (priced.kind === "custom") customPriced += 1;
    else mrrPence += interval === "year" ? Math.round(priced.totalPence / 12) : priced.totalPence;
  }
  return { mrrPence, payingWorkspaces: paying.size - customPriced, customPriced, billed };
}

/** Keep this month's MRR (the daily billing run calls this; the month's last run wins). */
export async function snapshotMrr(db: Db, now = new Date()) {
  const mrr = await currentMrr(db, now);
  const values = { mrrPence: mrr.mrrPence, payingWorkspaces: mrr.payingWorkspaces, billedStandard: mrr.billed.standard, billedPlus: mrr.billed.plus, billedPro: mrr.billed.pro, takenAt: now };
  await db
    .insert(mrrSnapshots)
    .values({ month: monthOf(now).key, ...values })
    .onConflictDoUpdate({ target: mrrSnapshots.month, set: values });
  log.info("business.mrr_snapshot", { month: monthOf(now).key, mrrPence: mrr.mrrPence });
  return mrr;
}

/** The 12 months before this one, oldest first, each with its MRR at the month's end; null where no snapshot was taken. */
export async function mrrHistory(db: Db, now = new Date()) {
  const thisMonth = monthOf(now);
  const months: Month[] = [];
  for (let back = 12; back >= 1; back -= 1) {
    const at = new Date(Date.UTC(thisMonth.from.getUTCFullYear(), thisMonth.from.getUTCMonth() - back, 1));
    months.push(monthOf(at));
  }
  const kept = await db.select().from(mrrSnapshots).where(inArray(mrrSnapshots.month, months.map((m) => m.key)));
  return months.map((month) => ({ month, mrrPence: kept.find((k) => k.month === month.key)?.mrrPence ?? null }));
}

/** Free Sites in open Workspaces, soonest ending first, with their Workspace; `endingWithin` days limits it. */
export async function freeSites(db: Db, now = new Date(), endingWithin?: number) {
  return db
    .select({ siteId: sites.id, siteName: sites.name, plan: sites.plan, freeUntil: sites.freeUntil, artistName: artists.name, workspaceId: workspaces.id, workspaceName: workspaces.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(and(isNull(workspaces.closedAt), gt(sites.freeUntil, now), endingWithin === undefined ? undefined : lte(sites.freeUntil, new Date(now.getTime() + endingWithin * DAY_MS))))
    .orderBy(asc(sites.freeUntil), asc(workspaces.name), asc(sites.name));
}

/**
 * Workspaces made, Suspended and Closed in a month. Suspensions and closes
 * come from the Platform log, so ones since lifted or reopened still count.
 */
export async function workspaceMovements(db: Db, month: Month) {
  const [made] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(workspaces)
    .where(and(gte(workspaces.createdAt, month.from), lt(workspaces.createdAt, month.to)));
  const moved = await db
    .select({ kind: platformLog.kind, n: sql<number>`count(distinct ${platformLog.workspaceId})::int` })
    .from(platformLog)
    .where(and(inArray(platformLog.kind, ["workspace.suspended", "workspace.closed"]), gte(platformLog.at, month.from), lt(platformLog.at, month.to)))
    .groupBy(platformLog.kind);
  const count = (kind: string) => moved.find((m) => m.kind === kind)?.n ?? 0;
  return { made: made.n, suspended: count("workspace.suspended"), closed: count("workspace.closed") };
}

/** One-off income in a month: creator purchases and step packs paid (given ones bring in nothing). */
export async function oneOffIncome(db: Db, month: Month) {
  const rows = await db
    .select({ kind: aiPurchases.kind, n: sql<number>`count(*)::int` })
    .from(aiPurchases)
    .where(and(eq(aiPurchases.status, "paid"), gte(aiPurchases.activeFrom, month.from), lt(aiPurchases.activeFrom, month.to)))
    .groupBy(aiPurchases.kind);
  const creators = rows.find((r) => r.kind === "creator")?.n ?? 0;
  const packs = rows.find((r) => r.kind === "steps")?.n ?? 0;
  return { creators, packs, pence: creators * AI_CREATOR_PENCE + packs * STEP_PACK_PENCE };
}

/** Everything on the Business numbers screen, for this month. */
export async function businessNumbers(db: Db, now = new Date()) {
  const month = monthOf(now);
  const [mrr, history, free, ending, movements, oneOff, ai] = await Promise.all([
    currentMrr(db, now),
    mrrHistory(db, now),
    freeSites(db, now),
    freeSites(db, now, 30),
    workspaceMovements(db, month),
    oneOffIncome(db, month),
    aiSpendFor(db, month),
  ]);
  return { month, mrr, history, free, ending, movements, oneOff, ai: { spentMicroUsd: ai.totalMicroUsd, incomePence: ai.incomePence } };
}

