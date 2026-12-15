import { and, count, desc, eq, gt, gte, inArray, isNotNull, ne, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError, type WorkspaceErrorCode } from "../admin/workspace-error";
import { customerIdFor } from "../billing/billing";
import { AI_CREATOR_LOOKUP_KEY, STEP_PACK_LOOKUP_KEY, type BillingGateway } from "../billing/gateway";
import type { Db } from "../db/client";
import { aiPurchaseAsks, aiPurchases, artists, designSessions, designSteps, sites, staff, workspaces, type AiPurchaseKind, type StepSource } from "../db/schema";
import { siteHasPro } from "../billing/plus-check";
import { PRO_STEPS_PER_MONTH, STEP_PACK_STEPS } from "../billing/pricing";
import { aiPausedForSite } from "../platform/ai-spend";
import { parseSiteDateTime, siteDateParts } from "../content/dates";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { siteForDesign } from "../page-builder/page-builder";

/**
 * Paying for the AI site creator (#215, reworked in #297). The first design
 * is free: the New Site wizard's directions and build, then FREE_STEPS
 * refinement steps for every built Site. The £149 purchase is the design
 * sprint on top: paid once per Site by a Workspace owner on a Stripe Checkout
 * page (a Designer asks the owners by email instead), it opens CREATOR_DAYS
 * days of steps, fair-use capped at CREATOR_STEP_CAP in all, and briefs on
 * the Design with AI screen. Every source shares CREATOR_STEPS_PER_HOUR in
 * any hour; at a cap, steps pause.
 */

/** Refinement steps every built Site gets free, once (#297). */
export const FREE_STEPS = 20;
/** How long the creator stays open on a Site after it is paid for. */
export const CREATOR_DAYS = 30;
/** Fair use: the most steps in those days, and in any hour. */
export const CREATOR_STEP_CAP = 300;
export const CREATOR_STEPS_PER_HOUR = 60;
export { PRO_STEPS_PER_MONTH, STEP_PACK_STEPS };
/** How long a step pack's steps keep from its payment (#217). */
export const STEP_PACK_MONTHS = 12;
/** How long a Designer waits before asking the owners again about the same Site. */
const ASK_AGAIN_AFTER_MS = 3600_000;
/** How long the screen says it is waiting for Stripe after an owner went to pay. */
const WAITING_FOR_PAYMENT_MS = 3600_000;

const DAY_MS = 24 * 3600_000;
const HOUR_MS = 3600_000;

type Options = { now?: Date };

/** The creator's days on a Site: from payment (or our gift) for CREATOR_DAYS days. */
export type CreatorWindow = { from: Date; endsAt: Date; free: boolean };

/** The latest paid or given creator purchase whose days haven't ended, if any. */
async function windowOf(db: Pick<Db, "select">, siteId: string, now: Date): Promise<CreatorWindow | null> {
  const [latest] = await db
    .select({ activeFrom: aiPurchases.activeFrom, status: aiPurchases.status })
    .from(aiPurchases)
    .where(and(eq(aiPurchases.siteId, siteId), eq(aiPurchases.kind, "creator"), ne(aiPurchases.status, "pending")))
    .orderBy(desc(aiPurchases.activeFrom))
    .limit(1);
  if (!latest?.activeFrom) return null;
  const endsAt = new Date(latest.activeFrom.getTime() + CREATOR_DAYS * DAY_MS);
  return endsAt > now ? { from: latest.activeFrom, endsAt, free: latest.status === "free" } : null;
}

async function everBought(db: Pick<Db, "select">, siteId: string) {
  const [row] = await db
    .select({ id: aiPurchases.id })
    .from(aiPurchases)
    .where(and(eq(aiPurchases.siteId, siteId), eq(aiPurchases.kind, "creator"), ne(aiPurchases.status, "pending")))
    .limit(1);
  return Boolean(row);
}

/**
 * A Site's free steps (#297): the New Site wizard's free first design.
 * Null for a Site never built by the wizard (a sprint's build gets none);
 * else those used (failed ones give theirs back) and left, of FREE_STEPS.
 */
async function freeStepsOf(db: Pick<Db, "select">, siteId: string) {
  const [[built], [{ used }]] = await Promise.all([
    db
      .select({ id: designSessions.id })
      .from(designSessions)
      .where(and(eq(designSessions.siteId, siteId), isNotNull(designSessions.builtAt), eq(designSessions.refinesSite, true)))
      .limit(1),
    db
      .select({ used: count() })
      .from(designSteps)
      .innerJoin(designSessions, eq(designSteps.sessionId, designSessions.id))
      .where(and(eq(designSessions.siteId, siteId), eq(designSteps.allowance, "free"), ne(designSteps.status, "failed"))),
  ]);
  return built ? { used, cap: FREE_STEPS, left: Math.max(0, FREE_STEPS - used) } : null;
}

/** What the creator screen says about paying: the design sprint's days open now, and whether an owner's payment is on its way. */
export async function creatorFor(db: Pick<Db, "select">, siteId: string, now: Date) {
  const [window, bought, [pending], [{ freeLeft }]] = await Promise.all([
    windowOf(db, siteId, now),
    everBought(db, siteId),
    db
      .select({ id: aiPurchases.id })
      .from(aiPurchases)
      .where(and(eq(aiPurchases.siteId, siteId), eq(aiPurchases.kind, "creator"), eq(aiPurchases.status, "pending"), gt(aiPurchases.createdAt, new Date(now.getTime() - WAITING_FOR_PAYMENT_MS))))
      .limit(1),
    db
      .select({ freeLeft: workspaces.freeCreatorsLeft })
      .from(sites)
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
      .where(eq(sites.id, siteId)),
  ]);
  return {
    window,
    bought,
    waitingForPayment: !window && Boolean(pending),
    /** Creator purchases the Workspace was given and hasn't used yet (#219). */
    freeCreatorsLeft: freeLeft,
  };
}

export type CreatorStatus = Awaited<ReturnType<typeof creatorFor>>;

/** Before a brief is sent on the Design with AI screen, or a direction built from one: the design sprint is bought for the Site and its days haven't ended. A free first design is the New Site wizard's. */
export async function requireCreatorBought(db: Db, siteId: string, now: Date) {
  if (await windowOf(db, siteId, now)) return;
  throw new WorkspaceError((await everBought(db, siteId)) ? "creator-ended" : "creator-not-bought");
}

/** Why steps are paused: never bought, its days ended, all its steps used (the free ones, the sprint's, this month's Pro steps or the step packs'), too many in the last hour, or Band CMS paused the creator (#277). */
export type StepPause = "not-bought" | "free-used-up" | "ended" | "used-up" | "pro-used-up" | "packs-used-up" | "hourly" | "platform";

/** What a step is taken from: a built Site's free steps first, then the sprint's days, then the Pro Plan's month, then step packs. */
export type { StepSource };

/** What a step is taken from, kept on it: a step pack's steps are counted by pack. */
export type StepTaken = { allowance: StepSource; packId: string | null };

export type StepAllowance = {
  /** A built Site's free steps (#297): used of the cap, for ever. Null for a Site never built from a direction. */
  free: { used: number; cap: number; left: number } | null;
  /** The creator's days, while open: steps taken in them (done, undone or still working; failed ones don't count) of the cap. */
  creator: { used: number; cap: number; endsAt: Date } | null;
  /** The Pro Plan's steps this month, while the Site is on Pro: used of the cap, and when they start again. */
  pro: { used: number; cap: number; resetsAt: Date } | null;
  /** The Site's step packs still in their 12 months (#217): steps left in all, and when the first of those runs out. Null when it has none. */
  packs: { left: number; expiresAt: Date | null } | null;
  /** Steps in the last hour, of the most allowed, and when the oldest of them stops counting once at the most. */
  hourUsed: number;
  hourCap: number;
  resumesAt: Date | null;
  /** What the next step is taken from; null while paused. */
  next: StepSource | null;
  paused: StepPause | null;
};

/** Steps of the Site's sessions made at or after `from`, not failed, with what each was taken from (steps from before #216 were the creator's). */
async function stepsSince(db: Pick<Db, "select">, siteId: string, from: Date) {
  return db
    .select({ createdAt: designSteps.createdAt, source: designSteps.allowance })
    .from(designSteps)
    .innerJoin(designSessions, eq(designSteps.sessionId, designSessions.id))
    .where(and(eq(designSessions.siteId, siteId), gte(designSteps.createdAt, from), ne(designSteps.status, "failed")))
    .orderBy(designSteps.createdAt);
}

/** When a pack paid (or given) at `from` expires: STEP_PACK_MONTHS calendar months on. */
export function packExpiry(from: Date) {
  const expires = new Date(from);
  expires.setUTCMonth(expires.getUTCMonth() + STEP_PACK_MONTHS);
  return expires;
}

/** The Site's step packs not yet expired, soonest to expire first, with the steps left in each (failed steps give theirs back). */
async function packsOf(db: Pick<Db, "select">, siteId: string, now: Date) {
  const packs = await db
    .select({ id: aiPurchases.id, activeFrom: aiPurchases.activeFrom })
    .from(aiPurchases)
    .where(and(eq(aiPurchases.siteId, siteId), eq(aiPurchases.kind, "steps"), ne(aiPurchases.status, "pending")))
    .orderBy(aiPurchases.activeFrom);
  const live = packs.flatMap((p) => (p.activeFrom && packExpiry(p.activeFrom) > now ? [{ id: p.id, expiresAt: packExpiry(p.activeFrom) }] : []));
  if (live.length === 0) return [];
  const used = await db
    .select({ packId: designSteps.packId, used: count() })
    .from(designSteps)
    .where(and(inArray(designSteps.packId, live.map((p) => p.id)), ne(designSteps.status, "failed")))
    .groupBy(designSteps.packId);
  return live.map((p) => ({ ...p, left: Math.max(0, STEP_PACK_STEPS - (used.find((u) => u.packId === p.id)?.used ?? 0)) }));
}

/** The start of the UK calendar month `now` is in, and of the next: Pro's steps start again each month. */
export function proMonth(now: Date) {
  const { year, month } = siteDateParts(now);
  const next = month === "12" ? `${Number(year) + 1}-01` : `${year}-${String(Number(month) + 1).padStart(2, "0")}`;
  const startOf = (yearMonth: string) => {
    const start = parseSiteDateTime(`${yearMonth}-01T00:00`);
    if (!start) throw new Error(`No UK midnight on ${yearMonth}-01`);
    return start;
  };
  return { from: startOf(`${year}-${month}`), resetsAt: startOf(next) };
}

/**
 * How many steps the Site has used and has left, what its next step is
 * taken from, and whether steps are paused now. A Site built by the New
 * Site wizard uses its free steps first, then the design sprint's days, then
 * the Pro Plan's steps for the month, then step packs, the one expiring
 * soonest first.
 */
export async function stepAllowance(db: Pick<Db, "select">, siteId: string, now: Date): Promise<StepAllowance> {
  return (await allowanceAndPack(db, siteId, now)).allowance;
}

async function allowanceAndPack(db: Pick<Db, "select">, siteId: string, now: Date): Promise<{ allowance: StepAllowance; packId: string | null }> {
  const [free, window, onPro, livePacks] = await Promise.all([freeStepsOf(db, siteId), windowOf(db, siteId, now), siteHasPro(db, siteId), packsOf(db, siteId, now)]);
  const month = proMonth(now);
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const earliest = [hourAgo, ...(window ? [window.from] : []), ...(onPro ? [month.from] : [])].reduce((a, b) => (a < b ? a : b));
  const steps = await stepsSince(db, siteId, earliest);
  const creatorUsed = window ? steps.filter((s) => s.createdAt >= window.from && (s.source === "creator" || s.source === null)).length : 0;
  const proUsed = onPro ? steps.filter((s) => s.createdAt >= month.from && s.source === "pro").length : 0;
  const recent = steps.filter((s) => s.createdAt > hourAgo && s.createdAt <= now);
  const resumesAt = recent.length >= CREATOR_STEPS_PER_HOUR ? new Date(recent[recent.length - CREATOR_STEPS_PER_HOUR].createdAt.getTime() + HOUR_MS) : null;

  const creator = window ? { used: creatorUsed, cap: CREATOR_STEP_CAP, endsAt: window.endsAt } : null;
  const pro = onPro ? { used: proUsed, cap: PRO_STEPS_PER_MONTH, resetsAt: month.resetsAt } : null;
  const nextPack = livePacks.find((p) => p.left > 0) ?? null;
  const packs = livePacks.length > 0 ? { left: livePacks.reduce((sum, p) => sum + p.left, 0), expiresAt: nextPack?.expiresAt ?? null } : null;
  const source: StepSource | null =
    free && free.left > 0 ? "free" : creator && creator.used < creator.cap ? "creator" : pro && pro.used < pro.cap ? "pro" : nextPack ? "pack" : null;
  // Band CMS paused the creator for this Workspace or for everyone (#277): before anything else.
  const paused: StepPause | null = (await aiPausedForSite(db, siteId))
    ? "platform"
    : !source
    ? pro
      ? "pro-used-up"
      : creator
        ? "used-up"
        : packs
          ? "packs-used-up"
          : (await everBought(db, siteId))
            ? "ended"
            : free
              ? "free-used-up"
              : "not-bought"
    : resumesAt
      ? "hourly"
      : null;
  const allowance = { free, creator, pro, packs, hourUsed: recent.length, hourCap: CREATOR_STEPS_PER_HOUR, resumesAt, next: paused ? null : source, paused };
  return { allowance, packId: !paused && source === "pack" ? nextPack!.id : null };
}

/** The refusal for a step started while paused. */
export const pauseError = (paused: StepPause) => new WorkspaceError(PAUSE_ERRORS[paused]);

const PAUSE_ERRORS: Record<StepPause, WorkspaceErrorCode> = {
  "not-bought": "creator-not-bought",
  "free-used-up": "free-steps-used-up",
  ended: "creator-ended",
  "used-up": "design-steps-used-up",
  "pro-used-up": "pro-steps-used-up",
  "packs-used-up": "pack-steps-used-up",
  hourly: "design-steps-hourly",
  platform: "ai-paused",
};

/**
 * Before a step starts: refused while steps are paused, else what the step
 * is taken from (and which pack), to keep on it. Run inside the transaction
 * that adds the step: it takes a lock on the Site, so two steps started
 * together can't both take the last one.
 */
export async function requireStepAllowed(db: Pick<Db, "select" | "execute">, siteId: string, now: Date): Promise<StepTaken> {
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai-steps:${siteId}`}, 0))`);
  const { allowance, packId } = await allowanceAndPack(db, siteId, now);
  if (allowance.paused || !allowance.next) throw pauseError(allowance.paused ?? "not-bought");
  return { allowance: allowance.next, packId };
}

/**
 * An owner pays for the creator on a Site: a Stripe Checkout page for £149,
 * kept as a pending purchase until Stripe says it is paid
 * (src/billing/billing.ts: handleBillingEvent).
 */
export async function startCreatorPurchase(db: Db, actor: Actor, siteId: string, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }, options: Options = {}) {
  if (!actor.isOwner) throw new WorkspaceError("owner-only");
  const site = await siteForDesign(db, actor, siteId);
  const now = options.now ?? new Date();
  const creator = await creatorFor(db, siteId, now);
  if (creator.window) throw new WorkspaceError("creator-already-bought");
  // Someone went to pay within the hour: not a second charge while Stripe confirms the first.
  if (creator.waitingForPayment) throw new WorkspaceError("creator-payment-waiting");
  const purchase = await checkoutFor(db, actor, { siteId, kind: "creator", lookupKey: AI_CREATOR_LOOKUP_KEY, now }, gateway, urls);
  log.info("design.creator_checkout_started", { purchaseId: purchase.id, siteId, artistId: site.artistId });
  return purchase.url;
}

/**
 * An owner buys a step pack for a Site (#217): STEP_PACK_STEPS more steps,
 * on any Plan, paid on a Stripe Checkout page and counted from when Stripe
 * says it is paid. More than one may be bought.
 */
export async function startStepPackPurchase(db: Db, actor: Actor, siteId: string, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }, options: Options = {}) {
  if (!actor.isOwner) throw new WorkspaceError("owner-only");
  const site = await siteForDesign(db, actor, siteId);
  const purchase = await checkoutFor(db, actor, { siteId, kind: "steps", lookupKey: STEP_PACK_LOOKUP_KEY, now: options.now ?? new Date() }, gateway, urls);
  log.info("design.step_pack_checkout_started", { purchaseId: purchase.id, siteId, artistId: site.artistId });
  return purchase.url;
}

/** A pending purchase and the Stripe Checkout page that pays for it. */
async function checkoutFor(db: Db, actor: Actor, purchase: { siteId: string; kind: AiPurchaseKind; lookupKey: string; now: Date }, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }) {
  const customerId = await customerIdFor(db, actor.workspaceId, gateway);
  // Kept before Stripe is asked, so a payment on the page always has its purchase to mark paid.
  const [row] = await db.insert(aiPurchases).values({ siteId: purchase.siteId, kind: purchase.kind, status: "pending", startedBy: actor.id, createdAt: purchase.now }).returning({ id: aiPurchases.id });
  let made: { checkoutId: string; url: string };
  try {
    made = await gateway.paymentUrl({ customerId, workspaceId: actor.workspaceId, lookupKey: purchase.lookupKey, ...urls });
  } catch (error) {
    await db.delete(aiPurchases).where(eq(aiPurchases.id, row.id));
    throw error;
  }
  await db.update(aiPurchases).set({ checkoutId: made.checkoutId }).where(eq(aiPurchases.id, row.id));
  return { id: row.id, url: made.url };
}

/**
 * A Designer asks the Workspace's owners to pay for the creator, or a step
 * pack, on a Site: each owner is emailed a link to the creator screen, where
 * they can pay. Once an hour per Site at most. Returns how many owners were
 * emailed.
 */
export async function askOwnersToBuy(db: Db, mailer: Mailer, actor: Actor & { name: string }, siteId: string, input: { buying: AiPurchaseKind; link: string; now?: Date }) {
  // `link` may point at the brief whose direction the Designer wants built.
  const now = input.now ?? new Date();
  const site = await siteForDesign(db, actor, siteId);
  if (input.buying === "creator" && (await windowOf(db, siteId, now))) throw new WorkspaceError("creator-already-bought");
  const owners = await db.transaction(async (tx) => {
    // One ask at a time per Site, so two Designers asking together send one email each owner; once an hour for each thing bought.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai-ask:${siteId}`}, 0))`);
    const [recent] = await tx
      .select({ id: aiPurchaseAsks.id })
      .from(aiPurchaseAsks)
      .where(and(eq(aiPurchaseAsks.siteId, siteId), eq(aiPurchaseAsks.buying, input.buying), gt(aiPurchaseAsks.createdAt, new Date(now.getTime() - ASK_AGAIN_AFTER_MS))))
      .limit(1);
    if (recent) throw new WorkspaceError("creator-asked-recently");
    await tx.insert(aiPurchaseAsks).values({ siteId, askedBy: actor.id, buying: input.buying, createdAt: now });
    return tx.select({ email: staff.email }).from(staff).where(and(eq(staff.workspaceId, actor.workspaceId), eq(staff.isOwner, true)));
  });
  const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, actor.workspaceId));
  for (const owner of owners) {
    await mailer.send({ kind: "ai-creator-ask", buying: input.buying, to: owner.email, staffName: actor.name, siteName: site.name, artistName: site.artistName, workspaceName: workspace.name, link: input.link });
  }
  log.info("design.creator_asked", { siteId, artistId: site.artistId, owners: owners.length, buying: input.buying });
  return owners.length;
}

/**
 * An owner uses one of the Workspace's given creator purchases (#219) on a
 * Site instead of paying: the Site gets the creator free, its days starting
 * now. False when the Workspace has none left, so the owner pays instead;
 * refused when the Site already has the creator or a payment for it is on
 * its way.
 */
export async function useFreeCreator(db: Db, actor: Actor, siteId: string, options: Options = {}) {
  if (!actor.isOwner) throw new WorkspaceError("owner-only");
  const site = await siteForDesign(db, actor, siteId);
  const now = options.now ?? new Date();
  const used = await db.transaction(async (tx) => {
    // One at a time per Site, so pressing twice can't use two.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai-steps:${siteId}`}, 0))`);
    const creator = await creatorFor(tx, siteId, now);
    if (creator.window) throw new WorkspaceError("creator-already-bought");
    if (creator.waitingForPayment) throw new WorkspaceError("creator-payment-waiting");
    const [left] = await tx
      .update(workspaces)
      .set({ freeCreatorsLeft: sql`${workspaces.freeCreatorsLeft} - 1` })
      .where(and(eq(workspaces.id, actor.workspaceId), gt(workspaces.freeCreatorsLeft, 0)))
      .returning({ left: workspaces.freeCreatorsLeft });
    if (!left) return false;
    await tx.insert(aiPurchases).values({ siteId, kind: "creator", status: "free", startedBy: actor.id, activeFrom: now });
    return true;
  });
  if (used) log.info("design.free_creator_used", { siteId, artistId: site.artistId });
  return used;
}

/** Give a Workspace this many more creator purchases to use on Sites of its choosing, as for the pilot. For us, never Workspaces: the Platform admin's `giveFreeBuildsAs` logs it once committed. */
export async function grantFreeCreators(db: Pick<Db, "update">, workspaceId: string, count: number) {
  if (!Number.isInteger(count) || count < 1) throw new Error(`Not a number of free creators: ${count}`);
  const [workspace] = await db
    .update(workspaces)
    .set({ freeCreatorsLeft: sql`${workspaces.freeCreatorsLeft} + ${count}` })
    .where(eq(workspaces.id, workspaceId))
    .returning({ left: workspaces.freeCreatorsLeft });
  if (!workspace) throw new Error("No such Workspace");
  return workspace.left;
}

/** Give a Site a step pack without payment, as for tests and support: its 12 months start `now`. For us, never Workspaces. */
export async function grantStepPack(db: Db, siteId: string, options: Options = {}) {
  await db.insert(aiPurchases).values({ siteId, kind: "steps", status: "free", activeFrom: options.now ?? new Date() });
  log.info("design.step_pack_granted", { siteId });
}

/** Give a Site the creator without payment, as for the pilot: its days start `now`. For us, never Workspaces. */
export async function grantCreator(db: Db, siteId: string, options: Options = {}) {
  await db.insert(aiPurchases).values({ siteId, kind: "creator", status: "free", activeFrom: options.now ?? new Date() });
  log.info("design.creator_granted", { siteId });
}

