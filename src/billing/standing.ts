import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, billingAccounts, sites, staff, workspaces } from "../db/schema";
import type { Mailer, StandingEmail } from "../email/mailer";
import { log } from "../observability/log";
import { recordPlatformChange } from "../platform/platform-log";
import { billedSite } from "./billed-site";

/**
 * A Workspace's standing (#273, CONTEXT.md: Suspended Workspace). It becomes
 * Suspended by itself when Stripe's retries for a failed payment end, or once
 * an invited Workspace's 30 days to add payment details are up, while it has
 * billed Sites; paying (or every Site going free) lifts that at once. A
 * Platform owner's suspension by hand is left alone here.
 */

/**
 * Stripe statuses after which no more money is coming without the owner
 * acting: the retries for a failed payment ended (`unpaid`, or `canceled`
 * when Stripe is set to cancel then), or the owner cancelled. A Checkout that
 * never finished is the 30-day rule's business, not this one.
 */
const NOT_PAYING: readonly string[] = ["unpaid", "canceled"];
/** Stripe statuses while a payment is failing and Stripe is still retrying. */
export const PAYMENT_FAILING: readonly string[] = ["past_due"];
/** Stripe statuses that mean payment details are in place. */
export const PAYMENT_SET_UP: readonly string[] = ["active", "trialing", "past_due", "unpaid"];

export const BILLING_ACTOR = { script: "Billing" } as const;

export type StandingOptions = { now?: Date; mailer?: Mailer | null; adminOrigin?: string; /** Only lift a suspension for non-payment, never suspend. */ liftOnly?: boolean };

/** Whether the Workspace owes money it isn't paying: billed Sites, and Stripe has given up, or payment details are overdue. */
async function owesUnpaid(db: Pick<Db, "select">, workspaceId: string, now: Date) {
  const [row] = await db
    .select({
      dueBy: workspaces.paymentDueBy,
      status: billingAccounts.status,
      billedSites: sql<number>`(select count(*)::int from ${sites} inner join ${artists} on ${sites.artistId} = ${artists.id} where ${artists.workspaceId} = ${workspaces.id} and ${billedSite(now)})`,
    })
    .from(workspaces)
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId));
  if (!row || row.billedSites === 0) return false;
  if (row.status !== null && NOT_PAYING.includes(row.status)) return true;
  const detailsMissing = row.status === null || !PAYMENT_SET_UP.includes(row.status);
  return detailsMissing && row.dueBy !== null && row.dueBy <= now;
}

/** Email each owner of the Workspace about its standing, when a mailer and the admin's address are given. A failed send is logged, never thrown. */
export async function emailOwners(db: Db, workspace: { id: string; name: string; slug: string }, standing: StandingEmail["standing"], options: StandingOptions, extra: Pick<StandingEmail, "on" | "reason"> = {}) {
  if (!options.mailer || !options.adminOrigin) return;
  const owners = await db.select({ email: staff.email }).from(staff).where(and(eq(staff.workspaceId, workspace.id), eq(staff.isOwner, true)));
  const link = `${options.adminOrigin.replace(/\/$/, "")}/${workspace.slug}/billing`;
  for (const owner of owners) {
    try {
      await options.mailer.send({ kind: "workspace-standing", standing, to: owner.email, workspaceName: workspace.name, link, ...extra });
    } catch (error) {
      log.error("billing.standing_email_failed", error, { workspaceId: workspace.id, standing });
    }
  }
}

/**
 * Suspend a Workspace that owes unpaid money, or lift a suspension for
 * non-payment once it doesn't, under a row lock. Logged as Billing for the
 * Platform and the Workspace's owners, who are emailed. Says what changed.
 */
export async function checkStanding(db: Db, workspaceId: string, options: StandingOptions = {}): Promise<"suspended" | "lifted" | null> {
  const now = options.now ?? new Date();
  const result = await db.transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, suspendedFor: workspaces.suspendedFor, closedAt: workspaces.closedAt })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .for("update");
    if (!workspace || workspace.closedAt || workspace.suspendedFor === "by-hand") return null;
    const owes = await owesUnpaid(tx, workspaceId, now);
    if (owes && workspace.suspendedFor === null && !options.liftOnly) {
      await tx.update(workspaces).set({ suspendedAt: now, suspendedFor: "payment" }).where(eq(workspaces.id, workspaceId));
      await recordPlatformChange(tx, {
        actor: BILLING_ACTOR,
        kind: "workspace.suspended",
        summary: `Suspended ${workspace.name} for non-payment`,
        workspace: { id: workspace.id, name: workspace.name, ownerSummary: "Your Workspace was suspended because payment hasn't been made. Paying on Billing makes its Sites available again at once." },
        reason: "Payment not made",
      });
      return { workspace, change: "suspended" as const };
    }
    if (!owes && workspace.suspendedFor === "payment") {
      await tx.update(workspaces).set({ suspendedAt: null, suspendedFor: null, closingWarnings: 0 }).where(eq(workspaces.id, workspaceId));
      await recordPlatformChange(tx, {
        actor: BILLING_ACTOR,
        kind: "workspace.lifted",
        summary: `Lifted ${workspace.name}'s suspension: nothing is owed now`,
        workspace: { id: workspace.id, name: workspace.name, ownerSummary: "Your Workspace's suspension was lifted: its Sites are available again." },
        reason: "Payment made",
      });
      return { workspace, change: "lifted" as const };
    }
    return null;
  });
  if (!result) return null;
  log.info(`billing.workspace_${result.change}`, { workspaceId });
  await emailOwners(db, result.workspace, result.change, options);
  return result.change;
}

/** Tell a Workspace's owners their payment failed, when Stripe's status first turns to failing. */
export async function paymentFailed(db: Db, workspaceId: string, options: StandingOptions) {
  const [workspace] = await db.select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug }).from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!workspace) return;
  log.info("billing.payment_failed", { workspaceId });
  await emailOwners(db, workspace, "payment-failed", options);
}

/** The daily run's part: every Workspace that might owe, or is Suspended for non-payment, checked. */
export async function checkAllStanding(db: Db, options: StandingOptions = {}) {
  const now = options.now ?? new Date();
  const candidates = await db
    .selectDistinct({ id: workspaces.id })
    .from(workspaces)
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(
      and(
        isNull(workspaces.closedAt),
        sql`(${workspaces.suspendedFor} = 'payment' or (${workspaces.suspendedFor} is null and (${workspaces.paymentDueBy} <= ${now} or ${inArray(billingAccounts.status, [...NOT_PAYING])})))`,
      ),
    );
  let suspended = 0;
  let lifted = 0;
  for (const { id } of candidates) {
    const change = await checkStanding(db, id, { ...options, now });
    if (change === "suspended") suspended += 1;
    if (change === "lifted") lifted += 1;
  }
  log.info("billing.standing_checked", { workspaces: candidates.length, suspended, lifted });
  return { suspended, lifted };
}

/** For the admin's banners: whether the Workspace is Suspended (and why), and whether a payment is failing while Stripe retries. */
export async function workspaceStanding(db: Db, workspaceId: string) {
  const [row] = await db
    .select({ suspendedFor: workspaces.suspendedFor, status: billingAccounts.status })
    .from(workspaces)
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId));
  return { suspendedFor: row?.suspendedFor ?? null, paymentFailing: row?.status != null && PAYMENT_FAILING.includes(row.status) };
}
