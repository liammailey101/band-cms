import { and, eq, inArray, isNotNull, isNull, lte } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import { formatSiteDate } from "../content/dates";
import type { Db } from "../db/client";
import { artists, billingAccounts, designSessions, sites, workspaces } from "../db/schema";
import type { MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { PlatformError } from "../platform/platform-error";
import { recordPlatformChange, type PlatformActor } from "../platform/platform-log";
import { ENDED } from "./billing";
import type { BillingGateway } from "./gateway";
import { checkStanding, emailOwners, type StandingOptions } from "./standing";

/**
 * Closed Workspaces (#274, CONTEXT.md). An owner closes theirs on Billing, a
 * Platform owner closes one with a reason, or one Suspended for non-payment
 * for 6 months is closed after warnings. Its Sites go offline at once (the
 * proxy) and its subscription ends with the period paid for. For 90 days a
 * Platform owner can reopen it or download its Artist exports; then the
 * daily run deletes everything in it, Fans and media included.
 */

/** Days a Closed Workspace is kept before everything in it is deleted. */
export const KEPT_DAYS = 90;
/** Months Suspended for non-payment before a Workspace is closed. */
export const CLOSE_AFTER_MONTHS = 6;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ClosedBy = { owner: { id: string; name: string } } | { platform: PlatformActor & { id: string; name: string }; reason: string } | { nonPayment: true };
type Options = StandingOptions & { gateway?: BillingGateway | null };

/** The day everything in a Workspace closed at `closedAt` is deleted. */
export const deletedOn = (closedAt: Date) => new Date(closedAt.getTime() + KEPT_DAYS * DAY_MS);

/** The same day `months` later, or that month's last day when it is shorter (31 August → 28 or 29 February). */
function monthsAfter(date: Date, months: number) {
  const later = new Date(date);
  later.setUTCDate(1);
  later.setUTCMonth(later.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(later.getUTCFullYear(), later.getUTCMonth() + 1, 0)).getUTCDate();
  later.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return later;
}

/** The day a Workspace Suspended for non-payment at `suspendedAt` is closed. */
export const closesOn = (suspendedAt: Date) => monthsAfter(suspendedAt, CLOSE_AFTER_MONTHS);

/**
 * Tell Stripe what happens to the subscription: stop at the end of the period
 * paid for (closed), stop now (closed for non-payment, or about to be deleted),
 * or carry on (reopened). A failure is logged; for a Closed Workspace the
 * daily run asks again until Stripe says it has ended.
 */
async function endSubscription(db: Pick<Db, "select">, workspaceId: string, when: Parameters<BillingGateway["endSubscription"]>[0]["when"], gateway: BillingGateway | null | undefined) {
  const [account] = await db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspaceId));
  if (!gateway || !account?.stripeSubscriptionId || ENDED.includes(account.status)) return;
  try {
    await gateway.endSubscription({ subscriptionId: account.stripeSubscriptionId, when });
  } catch (error) {
    log.error("billing.end_subscription_failed", error, { workspaceId, when });
  }
}

const whoClosed = (by: ClosedBy): PlatformActor => ("owner" in by ? { script: `${by.owner.name} (Workspace owner)` } : "platform" in by ? { id: by.platform.id, name: by.platform.name } : { script: "Billing" });

/** Close a Workspace: offline at once, billing stops at the end of the period, everything deleted after 90 days. Logged; owners emailed. */
export async function closeWorkspace(db: Db, workspaceId: string, by: ClosedBy, options: Options = {}) {
  const now = options.now ?? new Date();
  const workspace = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, closedAt: workspaces.closedAt, suspendedFor: workspaces.suspendedFor })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    if (!found) throw new PlatformError("workspace-not-found");
    if (found.closedAt) throw new PlatformError("workspace-closed");
    // Closing for non-payment: only if it still hasn't paid.
    if ("nonPayment" in by && found.suspendedFor !== "payment") return null;
    await tx.update(workspaces).set({ closedAt: now, suspendedAt: null, suspendedFor: null, closingWarnings: 0 }).where(eq(workspaces.id, found.id));
    const words = "owner" in by ? `${by.owner.name} closed it on Billing` : "platform" in by ? "Band CMS closed it" : `it was suspended for non-payment for ${CLOSE_AFTER_MONTHS} months`;
    await recordPlatformChange(tx, {
      actor: whoClosed(by),
      kind: "workspace.closed",
      summary: `Closed ${found.name}`,
      workspace: { id: found.id, name: found.name, ownerSummary: `Your Workspace was closed (${words}). Its Sites are offline; everything in it is deleted for good on ${formatSiteDate(deletedOn(now))} unless it is reopened.` },
      reason: "owner" in by ? "Closed by its owner" : "platform" in by ? by.reason : "Payment not made",
    });
    return found;
  });
  if (!workspace) return false;
  log.info("billing.workspace_closed", { workspaceId, by: "owner" in by ? "owner" : "platform" in by ? "platform" : "non-payment" });
  // Nothing more is coming from a Workspace closed for non-payment: stop now, so Stripe stops retrying.
  await endSubscription(db, workspaceId, "nonPayment" in by ? "now" : "period-end", options.gateway);
  await emailOwners(db, workspace, "closed", options, { on: formatSiteDate(deletedOn(now)), ...("platform" in by ? { reason: by.reason } : {}) });
  return true;
}

/** A Workspace owner closes theirs on Billing, typing its name to confirm. */
export async function closeOwnWorkspace(db: Db, signedIn: { staff: { id: string; name: string; isOwner: boolean }; workspace: { id: string; name: string } }, typedName: string, options: Options = {}) {
  if (!signedIn.staff.isOwner) throw new WorkspaceError("not-permitted");
  if (typedName.trim().toLowerCase() !== signedIn.workspace.name.trim().toLowerCase()) throw new WorkspaceError("close-name-wrong", "confirmName");
  await closeWorkspace(db, signedIn.workspace.id, { owner: { id: signedIn.staff.id, name: signedIn.staff.name } }, options);
}

/** A Platform owner reopens a Workspace within its 90 days: its Sites come back, and billing carries on (or it is Suspended again if nothing pays). */
export async function reopenWorkspace(db: Db, actor: { id: string; name: string }, workspaceId: string, reason: string, options: Options = {}) {
  const now = options.now ?? new Date();
  await db.transaction(async (tx) => {
    const [found] = await tx.select({ id: workspaces.id, name: workspaces.name, closedAt: workspaces.closedAt }).from(workspaces).where(eq(workspaces.id, workspaceId)).for("update");
    if (!found) throw new PlatformError("workspace-not-found");
    if (!found.closedAt) throw new PlatformError("workspace-not-closed");
    if (deletedOn(found.closedAt) <= now) throw new PlatformError("reopen-too-late");
    await tx.update(workspaces).set({ closedAt: null }).where(eq(workspaces.id, found.id));
    await recordPlatformChange(tx, {
      actor,
      kind: "workspace.reopened",
      summary: `Reopened ${found.name}`,
      workspace: { id: found.id, name: found.name, ownerSummary: "Band CMS reopened your Workspace: its Sites are available again and nothing will be deleted." },
      reason,
    });
  });
  log.info("billing.workspace_reopened", { workspaceId });
  // A subscription that already ended stays ended: with billed Sites the Workspace is then Suspended until it pays again.
  await endSubscription(db, workspaceId, "carry-on", options.gateway);
  await checkStanding(db, workspaceId, { ...options, now });
}

/**
 * The daily run's part: warn owners of Workspaces Suspended for non-payment
 * at 5 months and a week before 6, close those past 6 months, ask Stripe
 * again to end Closed Workspaces' subscriptions, and delete everything in
 * Workspaces closed 90 or more days ago. One Workspace failing doesn't stop
 * the rest.
 */
export async function closeAndDeleteDue(db: Db, storage: MediaStorage, options: Options = {}) {
  const now = options.now ?? new Date();
  let warned = 0;
  let closed = 0;
  let deleted = 0;
  let failed = 0;
  const eachOf = async <T extends { id: string }>(rows: T[], work: (row: T) => Promise<void>) => {
    for (const row of rows) {
      try {
        await work(row);
      } catch (error) {
        failed += 1;
        log.error("billing.closing_failed", error, { workspaceId: row.id });
      }
    }
  };

  const suspended = await db
    .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, suspendedAt: workspaces.suspendedAt, closingWarnings: workspaces.closingWarnings })
    .from(workspaces)
    .where(and(eq(workspaces.suspendedFor, "payment"), isNotNull(workspaces.suspendedAt), isNull(workspaces.closedAt)));
  await eachOf(suspended, async (workspace) => {
    const closing = closesOn(workspace.suspendedAt!);
    if (closing <= now) {
      if (await closeWorkspace(db, workspace.id, { nonPayment: true }, { ...options, now })) closed += 1;
      return;
    }
    const due = closing.getTime() - 7 * DAY_MS <= now.getTime() ? 2 : monthsAfter(workspace.suspendedAt!, CLOSE_AFTER_MONTHS - 1) <= now ? 1 : 0;
    if (due <= workspace.closingWarnings) return;
    // Claim the warning first, so two runs never both send it.
    const claimed = await db.update(workspaces).set({ closingWarnings: due }).where(and(eq(workspaces.id, workspace.id), eq(workspaces.closingWarnings, workspace.closingWarnings))).returning({ id: workspaces.id });
    if (!claimed.length) return;
    await emailOwners(db, workspace, "closing-soon", options, { on: formatSiteDate(closing) });
    warned += 1;
  });

  // Stripe told again, in case the first time failed: "period-end" is harmless to repeat.
  const stillBilled = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .innerJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(and(isNotNull(workspaces.closedAt), isNotNull(billingAccounts.stripeSubscriptionId)));
  await eachOf(stillBilled, (workspace) => endSubscription(db, workspace.id, "period-end", options.gateway));

  const cutoff = new Date(now.getTime() - KEPT_DAYS * DAY_MS);
  const expired = await db.select({ id: workspaces.id }).from(workspaces).where(lte(workspaces.closedAt, cutoff));
  await eachOf(expired, async ({ id }) => {
    // A yearly subscription can outlast the 90 days: end it now, before its record goes.
    await endSubscription(db, id, "now", options.gateway);
    const gone = await db.transaction(async (tx) => {
      const [workspace] = await tx.select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug }).from(workspaces).where(and(eq(workspaces.id, id), lte(workspaces.closedAt, cutoff))).for("update");
      if (!workspace) return null;
      const artistIds = (await tx.select({ id: artists.id }).from(artists).where(eq(artists.workspaceId, id))).map((a) => a.id);
      const sessionIds = artistIds.length
        ? (await tx.select({ id: designSessions.id }).from(designSessions).innerJoin(sites, eq(designSessions.siteId, sites.id)).where(inArray(sites.artistId, artistIds))).map((s) => s.id)
        : [];
      if (artistIds.length) await tx.delete(artists).where(inArray(artists.id, artistIds));
      await tx.delete(workspaces).where(eq(workspaces.id, id));
      await recordPlatformChange(tx, {
        actor: { script: "Daily clean-up" },
        kind: "workspace.deleted",
        summary: `Deleted everything in ${workspace.name} (${workspace.slug}), ${KEPT_DAYS} days after it closed`,
        workspace: { id, name: workspace.name },
      });
      return { folders: [...artistIds, ...sessionIds] };
    });
    if (!gone) return;
    // Files last, once the rows are gone for good: media under each Artist, the AI creator's brief images and reference shots under each design session.
    for (const folder of gone.folders) await storage.deleteFolder(folder);
    deleted += 1;
    log.info("billing.workspace_deleted", { workspaceId: id, folders: gone.folders.length });
  });

  log.info("billing.closing_checked", { warned, closed, deleted, failed });
  return { warned, closed, deleted, failed };
}
