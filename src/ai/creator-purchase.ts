import { and, count, desc, eq, gt, gte, isNull, ne, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError, type WorkspaceErrorCode } from "../admin/workspace-error";
import { customerIdFor } from "../billing/billing";
import { AI_CREATOR_LOOKUP_KEY, type BillingGateway } from "../billing/gateway";
import type { Db } from "../db/client";
import { aiPurchaseAsks, aiPurchases, designSessions, designSteps, staff, workspaces } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { siteForDesign } from "../page-builder/page-builder";

/**
 * Paying for the AI site creator (#215). Writing a Design brief and seeing
 * its directions is free for a Site's first FREE_BRIEFS briefs. Building a
 * Site from a direction needs the creator bought for that Site: £149 once,
 * paid by a Workspace owner on a Stripe Checkout page (a Designer asks the
 * owners by email instead). Paying opens CREATOR_DAYS days of steps, fair-use
 * capped at CREATOR_STEP_CAP in all and CREATOR_STEPS_PER_HOUR in any hour;
 * at a cap, steps pause.
 */

/** Design briefs a Site may write before the creator is bought. */
export const FREE_BRIEFS = 2;
/** How long the creator stays open on a Site after it is paid for. */
export const CREATOR_DAYS = 30;
/** Fair use: the most steps in those days, and in any hour. */
export const CREATOR_STEP_CAP = 300;
export const CREATOR_STEPS_PER_HOUR = 60;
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

/** Briefs that used up a free one: all but those that came back with nothing. */
async function briefsWritten(db: Pick<Db, "select">, siteId: string) {
  const [{ written }] = await db
    .select({ written: count() })
    .from(designSessions)
    .where(and(eq(designSessions.siteId, siteId), isNull(designSessions.failure)));
  return written;
}

/** What the creator screen says about paying: the days open now, the free briefs used, and whether an owner's payment is on its way. */
export async function creatorFor(db: Db, siteId: string, now: Date) {
  const [window, bought, briefs, [pending]] = await Promise.all([
    windowOf(db, siteId, now),
    everBought(db, siteId),
    briefsWritten(db, siteId),
    db
      .select({ id: aiPurchases.id })
      .from(aiPurchases)
      .where(and(eq(aiPurchases.siteId, siteId), eq(aiPurchases.status, "pending"), gt(aiPurchases.createdAt, new Date(now.getTime() - WAITING_FOR_PAYMENT_MS))))
      .limit(1),
  ]);
  return { window, bought, freeBriefsLeft: window ? null : Math.max(0, FREE_BRIEFS - briefs), waitingForPayment: !window && Boolean(pending) };
}

export type CreatorStatus = Awaited<ReturnType<typeof creatorFor>>;

/** Before a brief is sent: past the free briefs, only while the creator is bought and its days last. */
export async function requireFreeBrief(db: Db, siteId: string, now: Date) {
  if (await windowOf(db, siteId, now)) return;
  if ((await briefsWritten(db, siteId)) >= FREE_BRIEFS) throw new WorkspaceError("design-free-briefs-used");
}

/** Before building from a direction: the creator is bought for the Site and its days haven't ended. */
export async function requireCreatorBought(db: Db, siteId: string, now: Date) {
  if (await windowOf(db, siteId, now)) return;
  throw new WorkspaceError((await everBought(db, siteId)) ? "creator-ended" : "creator-not-bought");
}

/** Why steps are paused: never bought, its days ended, all its steps used, or too many in the last hour. */
export type StepPause = "not-bought" | "ended" | "used-up" | "hourly";

export type StepAllowance = {
  /** Steps taken in the creator's days (done, undone or still working; failed ones don't count). */
  used: number;
  cap: number;
  endsAt: Date | null;
  /** Steps in the last hour, and when the oldest of them stops counting. */
  hourUsed: number;
  hourCap: number;
  resumesAt: Date | null;
  paused: StepPause | null;
};

/** Steps of the Site's sessions made at or after `from`, not failed. */
async function stepsSince(db: Pick<Db, "select">, siteId: string, from: Date) {
  return db
    .select({ createdAt: designSteps.createdAt })
    .from(designSteps)
    .innerJoin(designSessions, eq(designSteps.sessionId, designSessions.id))
    .where(and(eq(designSessions.siteId, siteId), gte(designSteps.createdAt, from), ne(designSteps.status, "failed")))
    .orderBy(designSteps.createdAt);
}

/** How many steps the Site has used and has left, and whether steps are paused now. */
export async function stepAllowance(db: Pick<Db, "select">, siteId: string, now: Date): Promise<StepAllowance> {
  const window = await windowOf(db, siteId, now);
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  const [inWindow, lastHour] = await Promise.all([window ? stepsSince(db, siteId, window.from) : [], stepsSince(db, siteId, hourAgo)]);
  const recent = lastHour.filter((s) => s.createdAt <= now);
  const used = inWindow.length;
  const resumesAt = recent.length >= CREATOR_STEPS_PER_HOUR ? new Date(recent[recent.length - CREATOR_STEPS_PER_HOUR].createdAt.getTime() + HOUR_MS) : null;
  const paused: StepPause | null = !window
    ? (await everBought(db, siteId))
      ? "ended"
      : "not-bought"
    : used >= CREATOR_STEP_CAP
      ? "used-up"
      : resumesAt
        ? "hourly"
        : null;
  return { used, cap: CREATOR_STEP_CAP, endsAt: window?.endsAt ?? null, hourUsed: recent.length, hourCap: CREATOR_STEPS_PER_HOUR, resumesAt, paused };
}

const PAUSE_ERRORS: Record<StepPause, WorkspaceErrorCode> = {
  "not-bought": "creator-not-bought",
  ended: "creator-ended",
  "used-up": "design-steps-used-up",
  hourly: "design-steps-hourly",
};

/**
 * Before a step starts: refused while steps are paused. Run inside the
 * transaction that adds the step: it takes a lock on the Site, so two steps
 * started together can't both take the last one.
 */
export async function requireStepAllowed(db: Pick<Db, "select" | "execute">, siteId: string, now: Date) {
  await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai-steps:${siteId}`}, 0))`);
  const { paused } = await stepAllowance(db, siteId, now);
  if (paused) throw new WorkspaceError(PAUSE_ERRORS[paused]);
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
  const customerId = await customerIdFor(db, actor.workspaceId, gateway);
  // Kept before Stripe is asked, so a payment on the page always has its purchase to mark paid.
  const [purchase] = await db.insert(aiPurchases).values({ siteId, kind: "creator", status: "pending", startedBy: actor.id, createdAt: now }).returning({ id: aiPurchases.id });
  let made: { checkoutId: string; url: string };
  try {
    made = await gateway.paymentUrl({ customerId, workspaceId: actor.workspaceId, lookupKey: AI_CREATOR_LOOKUP_KEY, ...urls });
  } catch (error) {
    await db.delete(aiPurchases).where(eq(aiPurchases.id, purchase.id));
    throw error;
  }
  const { checkoutId, url } = made;
  await db.update(aiPurchases).set({ checkoutId }).where(eq(aiPurchases.id, purchase.id));
  log.info("design.creator_checkout_started", { purchaseId: purchase.id, siteId, artistId: site.artistId });
  return url;
}

/**
 * A Designer asks the Workspace's owners to pay for the creator on a Site:
 * each owner is emailed a link to the creator screen, where they can pay.
 * Once an hour per Site at most. Returns how many owners were emailed.
 */
export async function askOwnersToBuyCreator(db: Db, mailer: Mailer, actor: Actor & { name: string }, siteId: string, input: { link: string; now?: Date }) {
  // `link` may point at the brief whose direction the Designer wants built.
  const now = input.now ?? new Date();
  const site = await siteForDesign(db, actor, siteId);
  if (await windowOf(db, siteId, now)) throw new WorkspaceError("creator-already-bought");
  const owners = await db.transaction(async (tx) => {
    // One ask at a time per Site, so two Designers asking together send one email each owner.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`ai-ask:${siteId}`}, 0))`);
    const [recent] = await tx
      .select({ id: aiPurchaseAsks.id })
      .from(aiPurchaseAsks)
      .where(and(eq(aiPurchaseAsks.siteId, siteId), gt(aiPurchaseAsks.createdAt, new Date(now.getTime() - ASK_AGAIN_AFTER_MS))))
      .limit(1);
    if (recent) throw new WorkspaceError("creator-asked-recently");
    await tx.insert(aiPurchaseAsks).values({ siteId, askedBy: actor.id, createdAt: now });
    return tx.select({ email: staff.email }).from(staff).where(and(eq(staff.workspaceId, actor.workspaceId), eq(staff.isOwner, true)));
  });
  const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, actor.workspaceId));
  for (const owner of owners) {
    await mailer.send({ kind: "ai-creator-ask", to: owner.email, staffName: actor.name, siteName: site.name, artistName: site.artistName, workspaceName: workspace.name, link: input.link });
  }
  log.info("design.creator_asked", { siteId, artistId: site.artistId, owners: owners.length });
  return owners.length;
}

/** Give a Site the creator without payment, as for the pilot: its days start `now`. For us, never Workspaces. */
export async function grantCreator(db: Db, siteId: string, options: Options = {}) {
  await db.insert(aiPurchases).values({ siteId, kind: "creator", status: "free", activeFrom: options.now ?? new Date() });
  log.info("design.creator_granted", { siteId });
}

