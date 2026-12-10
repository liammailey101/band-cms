import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, billingAccounts, sites, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { stripeGateway, type BillingEvent, type BillingGateway } from "./gateway";
import { isBillingInterval, quote } from "./pricing";

/**
 * Billing a Workspace (CONTEXT.md: Billed Site) through Stripe. The bill
 * is the Workspace's billed Sites (those not marked free for now) at the
 * price src/billing/pricing.ts gives. Owners add payment details on a
 * Stripe Checkout page; after that, Stripe's subscription quantity follows
 * the billed Sites, both when Sites come and go and once a day (so free
 * periods that end are billed). Only Workspace owners reach these, by route.
 */

type Options = { now?: Date };

/** Where a Site counts towards the bill at this time. */
const billed = (now: Date) => or(isNull(sites.freeUntil), lte(sites.freeUntil, now));

async function countBilled(db: Pick<Db, "select">, workspaceId: string, now: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(artists.workspaceId, workspaceId), billed(now)));
  return row.count;
}

/** Create or change the Workspace's billing record. */
async function saveAccount(db: Pick<Db, "insert">, workspaceId: string, values: Partial<Omit<typeof billingAccounts.$inferInsert, "workspaceId">>) {
  await db
    .insert(billingAccounts)
    .values({ workspaceId, ...values })
    .onConflictDoUpdate({ target: billingAccounts.workspaceId, set: { ...values, updatedAt: new Date() } });
}

/** Stripe statuses after which the owner starts again with a new Checkout. */
const ENDED: readonly (string | null)[] = ["canceled", "incomplete_expired"];

async function accountOf(db: Pick<Db, "select">, workspaceId: string) {
  const [row] = await db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspaceId));
  return row ?? null;
}

/** The billing screen: every Site with any free period, how many are billed, the price, and the payment set-up. */
export async function billingForOwner(db: Db, workspaceId: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const [listed, account, billedSites] = await Promise.all([
    db
      .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistName: artists.name, freeUntil: sites.freeUntil })
      .from(sites)
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(eq(artists.workspaceId, workspaceId))
      .orderBy(asc(artists.name), asc(sites.name)),
    accountOf(db, workspaceId),
    countBilled(db, workspaceId, now),
  ]);
  const interval = account?.interval ?? "month";
  return {
    sites: listed.map((site) => ({ ...site, freeUntil: site.freeUntil && site.freeUntil > now ? site.freeUntil : null })),
    billedSites,
    quote: quote(billedSites, interval),
    account: { interval, status: account?.status ?? null, hasPaymentDetails: Boolean(account?.stripeSubscriptionId) },
  };
}

/** Start paying: a Stripe Checkout page for the billed Sites, making the Stripe customer the first time. */
export async function startCheckout(db: Db, workspaceId: string, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }, options: Options = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (account?.stripeSubscriptionId && !ENDED.includes(account.status)) throw new WorkspaceError("billing-already-set-up");
  const interval = account?.interval ?? "month";
  const quantity = await countBilled(db, workspaceId, now);
  const priced = quote(quantity, interval);
  if (priced.kind === "custom") throw new WorkspaceError("billing-custom");
  if (quantity === 0) throw new WorkspaceError("billing-nothing-to-pay");
  let customerId = account?.stripeCustomerId ?? null;
  if (!customerId) {
    const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
    customerId = await gateway.createCustomer({ name: workspace.name, workspaceId });
    await saveAccount(db, workspaceId, { stripeCustomerId: customerId });
  }
  log.info("billing.checkout_started", { workspaceId, interval, quantity });
  return gateway.checkoutUrl({ customerId, workspaceId, interval, quantity, ...urls });
}

/** Stripe's billing portal, for changing payment details and seeing invoices. */
export async function openBillingPortal(db: Db, workspaceId: string, gateway: BillingGateway, returnUrl: string) {
  const account = await accountOf(db, workspaceId);
  if (!account?.stripeCustomerId) throw new WorkspaceError("billing-not-set-up");
  return gateway.portalUrl({ customerId: account.stripeCustomerId, returnUrl });
}

/**
 * Pay monthly or yearly from now on (prorated by Stripe once subscribed).
 * The quantity sent to Stripe is forgotten, so if Stripe can't be reached
 * now the daily run sends the new interval.
 */
export async function chooseBillingInterval(db: Db, workspaceId: string, interval: string, gateway: BillingGateway | null) {
  if (!isBillingInterval(interval)) throw new WorkspaceError("billing-interval-invalid", "interval");
  await saveAccount(db, workspaceId, { interval, quantity: null });
  log.info("billing.interval_chosen", { workspaceId, interval });
  await syncBillingAfterChange(db, workspaceId, gateway);
}

/**
 * Bring the Workspace's Stripe subscription in step with its billed Sites
 * and interval. Does nothing before payment details are added, when nothing
 * changed, or above the automatically priced Sites (logged, for us to agree a price).
 */
export async function syncBilling(db: Db, workspaceId: string, gateway: BillingGateway | null, options: Options = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (!account?.stripeSubscriptionId || ENDED.includes(account.status) || !gateway) return;
  const quantity = await countBilled(db, workspaceId, now);
  if (quote(quantity, account.interval).kind === "custom") {
    log.warn("billing.custom_needed", { workspaceId, sites: quantity });
    return;
  }
  if (account.quantity === quantity) return;
  await gateway.setSubscription({ subscriptionId: account.stripeSubscriptionId, interval: account.interval, quantity });
  await db.update(billingAccounts).set({ quantity, updatedAt: now }).where(eq(billingAccounts.workspaceId, workspaceId));
  log.info("billing.synced", { workspaceId, interval: account.interval, quantity, previous: account.quantity });
}

/**
 * After a Site is added or removed: sync, but never fail the change itself.
 * A sync that fails is logged and caught up by the daily run.
 */
export async function syncBillingAfterChange(db: Db, workspaceId: string, gateway: BillingGateway | null = stripeGateway()) {
  try {
    await syncBilling(db, workspaceId, gateway);
  } catch (error) {
    log.error("billing.sync_failed", error, { workspaceId });
  }
}

/** The daily run: every subscribed Workspace brought in step, so free periods that ended start being billed. */
export async function syncAllBilling(db: Db, gateway: BillingGateway | null, options: Options = {}) {
  const subscribed = await db.select({ workspaceId: billingAccounts.workspaceId }).from(billingAccounts).where(isNotNull(billingAccounts.stripeSubscriptionId));
  let failed = 0;
  for (const { workspaceId } of subscribed) {
    try {
      await syncBilling(db, workspaceId, gateway, options);
    } catch (error) {
      failed++;
      log.error("billing.sync_failed", error, { workspaceId });
    }
  }
  log.info("billing.sync_all", { workspaces: subscribed.length, failed });
  return { workspaces: subscribed.length, failed };
}

/**
 * What Stripe told us: a finished Checkout links the subscription; later
 * changes update its status and interval. Stripe may send these in any
 * order, so a subscription change can arrive first (matched by its
 * customer) and the Checkout then leaves its status alone.
 */
export async function handleBillingEvent(db: Db, event: BillingEvent) {
  if (event.type === "ignored") return;
  if (event.type === "checkout-completed") {
    const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.id, event.workspaceId));
    if (!workspace) {
      log.warn("billing.event_unmatched", { event: "checkout-completed" });
      return;
    }
    const account = await accountOf(db, event.workspaceId);
    if (account?.stripeSubscriptionId === event.subscriptionId) return;
    if (account?.stripeSubscriptionId && !ENDED.includes(account.status)) {
      log.warn("billing.second_subscription", { workspaceId: event.workspaceId });
    }
    await saveAccount(db, event.workspaceId, { stripeCustomerId: event.customerId, stripeSubscriptionId: event.subscriptionId, status: "incomplete", quantity: null });
    log.info("billing.subscribed", { workspaceId: event.workspaceId });
    return;
  }
  const values = { status: event.status, ...(event.interval ? { interval: event.interval } : {}), updatedAt: new Date() };
  let changed = await db
    .update(billingAccounts)
    .set(values)
    .where(eq(billingAccounts.stripeSubscriptionId, event.subscriptionId))
    .returning({ workspaceId: billingAccounts.workspaceId });
  if (changed.length === 0 && event.customerId) {
    // Arrived before the Checkout: the customer is ours, the subscription not yet linked.
    changed = await db
      .update(billingAccounts)
      .set({ ...values, stripeSubscriptionId: event.subscriptionId, quantity: null })
      .where(and(eq(billingAccounts.stripeCustomerId, event.customerId), or(isNull(billingAccounts.stripeSubscriptionId), inArray(billingAccounts.status, ["canceled", "incomplete_expired"]))))
      .returning({ workspaceId: billingAccounts.workspaceId });
  }
  if (changed.length === 0) log.warn("billing.event_unmatched", { event: "subscription-changed", status: event.status });
  else log.info("billing.status_changed", { workspaceId: changed[0].workspaceId, status: event.status });
}

/**
 * Mark a Site free until a time (such as the pilot's free first year), or
 * billed as usual again with null. For us to run (npm run billing:free-site), never Workspaces.
 */
export async function setSiteFreeUntil(db: Db, subdomain: string, until: Date | null) {
  const updated = await db.update(sites).set({ freeUntil: until }).where(eq(sites.subdomain, subdomain)).returning({ id: sites.id, artistId: sites.artistId });
  if (updated.length === 0) throw new Error(`No Site has the address ${subdomain}`);
  const [owner] = await db.select({ workspaceId: artists.workspaceId }).from(artists).where(eq(artists.id, updated[0].artistId));
  log.info("billing.site_free", { siteId: updated[0].id, until: until?.toISOString() ?? null });
  await syncBillingAfterChange(db, owner.workspaceId);
}
