import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import type { ModelUsage } from "../ai/design-model";
import { costEstimateUsd } from "../ai/design-model";
import { billedSite } from "../billing/billed-site";
import { AI_CREATOR_PENCE, PLAN_PENCE_PER_SITE_MONTH, STEP_PACK_PENCE } from "../billing/pricing";
import type { Db } from "../db/client";
import { aiCalls, aiPurchases, artists, designSessions, platformSettings, platformStaff, sites, workspaces } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { platformOriginFromEnv } from "../routing/platform-domain";
import { PlatformError } from "./platform-error";
import { reasonGiven, recordPlatformChange } from "./platform-log";
import type { SignedInPlatformStaff } from "./sign-in";

/**
 * AI spend (#277): what the AI site creator's model calls cost, by
 * Workspace and Site, beside what each paid for AI; a monthly budget with
 * emails to Platform owners at 80% and 100% (only 100% when one call passes
 * both); and a switch that pauses the
 * creator for one Workspace or for everyone. Nothing stops by itself beyond
 * the creator's own fair-use caps.
 */

/** Pounds per US dollar for comparing spend (billed in dollars) with income (in pounds). A fixed rate, so a month's figures don't move. */
export const USD_TO_GBP = 0.79;
/** The share of a Pro Site's monthly price that pays for AI: Pro's price over Plus's. */
export const PRO_AI_PENCE = PLAN_PENCE_PER_SITE_MONTH.pro - PLAN_PENCE_PER_SITE_MONTH.plus;

/** A calendar month in UTC, as "2026-12". */
export type Month = { key: string; from: Date; to: Date };

export function monthOf(at: Date): Month {
  return monthFromKey(`${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`)!;
}

/** "2026-12" as a month; null for anything else. */
export function monthFromKey(key: string | undefined): Month | null {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(key ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  return { key: match[0], from: new Date(Date.UTC(year, month, 1)), to: new Date(Date.UTC(year, month + 1, 1)) };
}

/** "December 2026". */
export const monthName = (month: Month) => month.from.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** "$12.34" from millionths of a dollar. */
export const formatUsd = (microUsd: number) => `$${(microUsd / 1_000_000).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Millionths of a dollar as pence, at USD_TO_GBP. */
export const microUsdInPence = (microUsd: number) => Math.round((microUsd / 1_000_000) * USD_TO_GBP * 100);

/** The settings row, made if it isn't there yet. */
async function settings(db: Pick<Db, "select" | "insert">) {
  const [row] = await db.select().from(platformSettings).where(eq(platformSettings.id, 1));
  if (row) return row;
  await db.insert(platformSettings).values({ id: 1 }).onConflictDoNothing();
  return (await db.select().from(platformSettings).where(eq(platformSettings.id, 1)))[0];
}

/** The monthly budget in dollars (null when none is set) and whether the creator is paused for everyone. */
export async function aiSettings(db: Db) {
  const row = await settings(db);
  return { budgetUsd: row.aiBudgetUsd, pausedForAll: row.aiPausedAt !== null };
}

/** Whether the AI site creator is paused for this Site's Workspace, or for everyone (#277). */
export async function aiPausedForSite(db: Pick<Db, "select">, siteId: string) {
  const [row] = await db
    .select({ workspacePaused: workspaces.aiPausedAt, allPaused: platformSettings.aiPausedAt })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .leftJoin(platformSettings, eq(platformSettings.id, 1))
    .where(eq(sites.id, siteId));
  return Boolean(row && (row.workspacePaused || row.allPaused));
}

/** Whether the AI site creator is paused for this Design session's Workspace, or for everyone. */
/** Whether Band CMS paused the AI site creator for this Workspace, or for everyone (#277). */
export async function aiPausedForWorkspace(db: Pick<Db, "select">, workspaceId: string) {
  const [row] = await db
    .select({ workspacePaused: workspaces.aiPausedAt, allPaused: platformSettings.aiPausedAt })
    .from(workspaces)
    .leftJoin(platformSettings, eq(platformSettings.id, 1))
    .where(eq(workspaces.id, workspaceId));
  return Boolean(row && (row.workspacePaused || row.allPaused));
}

export async function aiPausedForSession(db: Pick<Db, "select">, designSessionId: string) {
  const [session] = await db.select({ siteId: designSessions.siteId }).from(designSessions).where(eq(designSessions.id, designSessionId));
  return session ? aiPausedForSite(db, session.siteId) : false;
}

type BudgetOptions = { mailer: Mailer; now?: Date; platformOrigin?: string };

/**
 * Keep what one model call used and cost, under its Design session's Site
 * and Workspace, then see whether the month's budget has been passed. Never
 * fails the call it records: a problem here is only logged.
 */
export async function recordAiCall(db: Db, designSessionId: string, usage: ModelUsage, options: BudgetOptions) {
  try {
    const [owner] = await db
      .select({ siteId: sites.id, workspaceId: artists.workspaceId })
      .from(designSessions)
      .innerJoin(sites, eq(designSessions.siteId, sites.id))
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(eq(designSessions.id, designSessionId));
    if (!owner) return;
    await keepAiCall(db, { ...owner, designSessionId }, usage, options);
  } catch (error) {
    log.error("ai.spend_record_failed", error, { designSessionId });
  }
}

/** Keep what one model call for a New Site wizard used and cost: under its Workspace, as no Site exists yet. */
export async function recordWorkspaceAiCall(db: Db, workspaceId: string, usage: ModelUsage, options: BudgetOptions) {
  try {
    await keepAiCall(db, { workspaceId, siteId: null, designSessionId: null }, usage, options);
  } catch (error) {
    log.error("ai.spend_record_failed", error, { workspaceId });
  }
}

type AiCallOwner = { workspaceId: string; siteId: string | null; designSessionId: string | null };

async function keepAiCall(db: Db, owner: AiCallOwner, usage: ModelUsage, options: BudgetOptions) {
  const cost = costEstimateUsd(usage);
  await db.insert(aiCalls).values({
    ...owner,
    model: usage.model,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    cacheReadTokens: usage.cacheReadTokens,
    cacheWriteTokens: usage.cacheWriteTokens,
    costMicroUsd: cost === null ? null : Math.round(cost * 1_000_000),
    ...(options.now ? { createdAt: options.now } : {}),
  });
  await checkAiBudget(db, options);
}

/** Spent this month, in millionths of a dollar. */
async function spentIn(db: Pick<Db, "select">, month: Month) {
  const [row] = await db
    .select({ spent: sql<number>`coalesce(sum(${aiCalls.costMicroUsd}), 0)::bigint` })
    .from(aiCalls)
    .where(and(gte(aiCalls.createdAt, month.from), lt(aiCalls.createdAt, month.to)));
  return Number(row.spent);
}

/**
 * Email every Platform owner once when the month's spend passes 80% of the
 * budget, and once more at 100%. The settings row says which went last, set
 * by compare-and-set so two calls together send each once.
 */
export async function checkAiBudget(db: Db, options: BudgetOptions) {
  const now = options.now ?? new Date();
  const month = monthOf(now);
  const { aiBudgetUsd: budget } = await settings(db);
  if (!budget) return null;
  const spent = await spentIn(db, month);
  const percent = spent >= budget * 1_000_000 ? 100 : spent >= budget * 800_000 ? 80 : 0;
  if (percent === 0) return null;
  const [claimed] = await db
    .update(platformSettings)
    .set({ aiBudgetWarnedMonth: month.key, aiBudgetWarnedPercent: percent })
    .where(
      and(
        eq(platformSettings.id, 1),
        or(sql`${platformSettings.aiBudgetWarnedMonth} is distinct from ${month.key}`, lt(platformSettings.aiBudgetWarnedPercent, percent)),
      ),
    )
    .returning({ id: platformSettings.id });
  if (!claimed) return null;
  const owners = await db.select({ email: platformStaff.email }).from(platformStaff).where(eq(platformStaff.role, "owner"));
  const link = `${(options.platformOrigin ?? platformOriginFromEnv()).replace(/\/$/, "")}/ai-spend`;
  for (const owner of owners) {
    try {
      await options.mailer.send({ kind: "ai-budget", to: owner.email, percent, spent: formatUsd(spent), budget: formatUsd(budget * 1_000_000), month: monthName(month), link });
    } catch (error) {
      log.error("ai.budget_email_failed", error, { percent });
    }
  }
  log.warn("ai.budget_reached", { percent, month: month.key });
  return percent;
}

type SiteSpend = { siteId: string | null; siteName: string; spentMicroUsd: number; calls: number; incomePence: number };
export type WorkspaceSpend = { workspaceId: string; workspaceName: string; paused: boolean; spentMicroUsd: number; incomePence: number; sites: SiteSpend[] };

/**
 * A month's AI spend and AI income, by Workspace and Site, biggest spend
 * first. Income: creator purchases and step packs paid that month, and each
 * billed Pro Site's AI share (PRO_AI_PENCE) for its Plan now. Given ones
 * bring in nothing.
 */
export async function aiSpendFor(db: Db, month: Month) {
  const spend = await db
    .select({
      workspaceId: aiCalls.workspaceId,
      siteId: aiCalls.siteId,
      spent: sql<number>`coalesce(sum(${aiCalls.costMicroUsd}), 0)::bigint`,
      calls: sql<number>`count(*)::int`,
      unpriced: sql<number>`(count(*) filter (where ${aiCalls.costMicroUsd} is null))::int`,
    })
    .from(aiCalls)
    .where(and(gte(aiCalls.createdAt, month.from), lt(aiCalls.createdAt, month.to)))
    .groupBy(aiCalls.workspaceId, aiCalls.siteId);
  const purchases = await db
    .select({ siteId: aiPurchases.siteId, kind: aiPurchases.kind, n: sql<number>`count(*)::int` })
    .from(aiPurchases)
    .where(and(eq(aiPurchases.status, "paid"), isNotNull(aiPurchases.activeFrom), gte(aiPurchases.activeFrom, month.from), lt(aiPurchases.activeFrom, month.to)))
    .groupBy(aiPurchases.siteId, aiPurchases.kind);
  // On Pro now, made before the month ended, billed by its end, in a Workspace not closed before it began.
  const proSites = await db
    .select({ siteId: sites.id })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(and(eq(sites.plan, "pro"), lt(sites.createdAt, month.to), billedSite(month.to), or(isNull(workspaces.closedAt), gte(workspaces.closedAt, month.from))));

  const income = new Map<string, number>();
  const add = (siteId: string, pence: number) => income.set(siteId, (income.get(siteId) ?? 0) + pence);
  for (const p of purchases) add(p.siteId, p.n * (p.kind === "creator" ? AI_CREATOR_PENCE : STEP_PACK_PENCE));
  for (const p of proSites) add(p.siteId, PRO_AI_PENCE);

  const siteIds = [...new Set([...spend.flatMap((s) => (s.siteId ? [s.siteId] : [])), ...income.keys()])];
  const siteRows = siteIds.length
    ? await db
        .select({ id: sites.id, name: sites.name, artistName: artists.name, workspaceId: artists.workspaceId })
        .from(sites)
        .innerJoin(artists, eq(sites.artistId, artists.id))
        .where(inArray(sites.id, siteIds))
    : [];
  const siteInfo = new Map(siteRows.map((s) => [s.id, s]));
  const workspaceIds = [...new Set([...spend.map((s) => s.workspaceId), ...siteRows.map((s) => s.workspaceId)])];
  const workspaceRows = workspaceIds.length ? await db.select({ id: workspaces.id, name: workspaces.name, aiPausedAt: workspaces.aiPausedAt }).from(workspaces).where(inArray(workspaces.id, workspaceIds)) : [];

  const byWorkspace = new Map<string, WorkspaceSpend>(workspaceRows.map((w) => [w.id, { workspaceId: w.id, workspaceName: w.name, paused: w.aiPausedAt !== null, spentMicroUsd: 0, incomePence: 0, sites: [] }]));
  const siteLine = (workspace: WorkspaceSpend, siteId: string | null) => {
    let line = workspace.sites.find((s) => s.siteId === siteId);
    if (!line) {
      const info = siteId ? siteInfo.get(siteId) : null;
      line = { siteId, siteName: info ? `${info.artistName}: ${info.name}` : "A deleted Site", spentMicroUsd: 0, calls: 0, incomePence: 0 };
      workspace.sites.push(line);
    }
    return line;
  };
  for (const s of spend) {
    const workspace = byWorkspace.get(s.workspaceId);
    if (!workspace) continue;
    const line = siteLine(workspace, s.siteId);
    line.spentMicroUsd += Number(s.spent);
    line.calls += s.calls;
    workspace.spentMicroUsd += Number(s.spent);
  }
  for (const [siteId, pence] of income) {
    const info = siteInfo.get(siteId);
    const workspace = info && byWorkspace.get(info.workspaceId);
    if (!workspace) continue;
    siteLine(workspace, siteId).incomePence += pence;
    workspace.incomePence += pence;
  }
  const workspacesSpend = [...byWorkspace.values()].sort((a, b) => b.spentMicroUsd - a.spentMicroUsd || a.workspaceName.localeCompare(b.workspaceName));
  for (const w of workspacesSpend) w.sites.sort((a, b) => b.spentMicroUsd - a.spentMicroUsd || a.siteName.localeCompare(b.siteName));
  return {
    totalMicroUsd: workspacesSpend.reduce((sum, w) => sum + w.spentMicroUsd, 0),
    /** Calls to a model the price list doesn't know: their cost isn't in the totals. */
    unpricedCalls: spend.reduce((sum, s) => sum + s.unpriced, 0),
    incomePence: workspacesSpend.reduce((sum, w) => sum + w.incomePence, 0),
    workspaces: workspacesSpend,
  };
}

/** Whether spend (in dollars, at USD_TO_GBP) is more than income: the rows that stand out. */
export const costsMoreThanItBrings = (line: { spentMicroUsd: number; incomePence: number }) => microUsdInPence(line.spentMicroUsd) > line.incomePence;

/** Months with any AI calls, newest first, for the month picker; always including this one. */
export async function aiSpendMonths(db: Db, now = new Date()) {
  const rows = await db
    .select({ month: sql<string>`to_char(${aiCalls.createdAt} at time zone 'UTC', 'YYYY-MM')` })
    .from(aiCalls)
    .groupBy(sql`1`)
    .orderBy(desc(sql`1`));
  const keys = new Set([monthOf(now).key, ...rows.map((r) => r.month)]);
  return [...keys].sort().reverse().map((key) => monthFromKey(key)!);
}

/** Set the monthly budget in whole dollars, or clear it with "". Platform owners only; logged. */
export async function setAiBudgetAs(db: Db, actor: SignedInPlatformStaff, input: { budget: string }) {
  if (actor.role !== "owner") throw new PlatformError("not-found");
  const text = input.budget.trim().replace(/^\$/, "").replace(/,/g, "");
  if (text !== "" && !/^\d{1,7}$/.test(text)) throw new PlatformError("ai-budget-invalid", "budget");
  const budget = text === "" ? null : Number(text);
  if (budget === 0) throw new PlatformError("ai-budget-invalid", "budget");
  const unchanged = await db.transaction(async (tx) => {
    const current = await settings(tx);
    if (current.aiBudgetUsd === budget) return true;
    // A different budget may warn again this month.
    await tx.update(platformSettings).set({ aiBudgetUsd: budget, aiBudgetWarnedPercent: 0 }).where(eq(platformSettings.id, 1));
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "ai.budget_set",
      summary: budget === null ? "Removed the monthly AI budget" : `Set the monthly AI budget to ${formatUsd(budget * 1_000_000)}`,

    });
  });
  log.info("platform.ai.budget_set", { budgetUsd: budget });
}

/**
 * Pause the AI site creator, or let it run again, for one Workspace or (with
 * no `workspaceId`) for everyone, with a reason. Platform owners only;
 * logged, and a Workspace's owners see theirs.
 */
export async function setAiPausedAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId?: string; paused: boolean; reason: string }, now = new Date()) {
  if (actor.role !== "owner") throw new PlatformError("not-found");
  const reason = reasonGiven(input.reason);
  const kind = input.paused ? "ai.paused" : "ai.resumed";
  await db.transaction(async (tx) => {
    if (input.workspaceId === undefined) {
      await settings(tx);
      await tx.update(platformSettings).set({ aiPausedAt: input.paused ? now : null }).where(eq(platformSettings.id, 1));
      await recordPlatformChange(tx, { actor: { id: actor.id, name: actor.name }, kind, summary: input.paused ? "Paused the AI site creator for everyone" : "Let the AI site creator run again for everyone", reason });
      return;
    }
    if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
    const [workspace] = await tx
      .update(workspaces)
      .set({ aiPausedAt: input.paused ? now : null })
      .where(eq(workspaces.id, input.workspaceId))
      .returning({ id: workspaces.id, name: workspaces.name });
    if (!workspace) throw new PlatformError("workspace-not-found");
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind,
      summary: `${input.paused ? "Paused" : "Let run again"} the AI site creator for ${workspace.name}`,
      workspace: { ...workspace, ownerSummary: input.paused ? "Band CMS paused the AI site creator for this Workspace" : "Band CMS let the AI site creator run again for this Workspace" },
      reason,
    });
  });
  log.info(`platform.${kind}`, { workspaceId: input.workspaceId ?? null });
}
