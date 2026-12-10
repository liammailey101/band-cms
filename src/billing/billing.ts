import { and, asc, eq, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, billingAccounts, sites, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { stripeGateway, type BillingEvent, type BillingGateway } from "./gateway";
import { quote, type BillingInterval } from "./pricing";

/**
 * Billing a Workspace (CONTEXT.md: Standard plan) through Stripe. The bill
 * is the Workspace's billable Sites (those not marked free for now) at the
 * price src/billing/pricing.ts gives. Owners add payment details on a
 * Stripe Checkout page; after that, Stripe's subscription quantity follows
 * the billable Sites, both when Sites come and go and once a day (so free
 * periods that end are billed). Only Workspace owners reach these, by route.
 */

type Options = { now?: Date };
const INTERVALS: readonly BillingInterval[] = ["month", "year"];

/** Where a Site counts towards the bill at this time. */
const billable = (now: Date) => or(isNull(sites.freeUntil), lte(sites.freeUntil, now));

async function countBillable(db: Pick<Db, "select">, workspaceId: string, now: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(artists.workspaceId, workspaceId), billable(now)));
  return row.count;
}

async function accountOf(db: Pick<Db, "select">, workspaceId: string) {
  const [row] = await db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspaceId));
  return row ?? null;
}

/** The billing screen: every Site with any free period, how many are billed, the price, and the payment set-up. */
export async function billingForOwner(db: Db, workspaceId: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const [listed, account, billableSites] = await Promise.all([
    db
      .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistName: artists.name, freeUntil: sites.freeUntil })
      .from(sites)
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(eq(artists.workspaceId, workspaceId))
      .orderBy(asc(artists.name), asc(sites.name)),
    accountOf(db, workspaceId),
    countBillable(db, workspaceId, now),
  ]);
  const interval = account?.interval ?? "month";
  return {
    sites: listed.map((site) => ({ ...site, freeUntil: site.freeUntil && site.freeUntil > now ? site.freeUntil : null })),
    billableSites,
    quote: quote(billableSites, interval),
    account: { interval, status: account?.status ?? null, hasPaymentDetails: Boolean(account?.stripeSubscriptionId) },
  };
}

/** Start paying: a Stripe Checkout page for the billable Sites, making the Stripe customer the first time. */
export async function startCheckout(db: Db, workspaceId: string, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }, options: Options = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (account?.stripeSubscriptionId && account.status !== "canceled") throw new WorkspaceError("billing-already-set-up");
  const interval = account?.interval ?? "month";
  const quantity = await countBillable(db, workspaceId, now);
  const priced = quote(quantity, interval);
  if (priced.kind === "custom") throw new WorkspaceError("billing-custom");
  if (quantity === 0) throw new WorkspaceError("billing-nothing-to-pay");
  let customerId = account?.stripeCustomerId ?? null;
  if (!customerId) {
    const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
    customerId = await gateway.createCustomer({ name: workspace.name, workspaceId });
    await db
      .insert(billingAccounts)
      .values({ workspaceId, stripeCustomerId: customerId })
      .onConflictDoUpdate({ target: billingAccounts.workspaceId, set: { stripeCustomerId: customerId, updatedAt: now } });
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

/** Pay monthly or yearly from now on (prorated by Stripe once subscribed). */
export async function chooseBillingInterval(db: Db, workspaceId: string, interval: BillingInterval, gateway: BillingGateway | null, options: Options = {}) {
  if (!INTERVALS.includes(interval)) throw new WorkspaceError("billing-interval-invalid", "interval");
  const now = options.now ?? new Date();
  await db
    .insert(billingAccounts)
    .values({ workspaceId, interval })
    .onConflictDoUpdate({ target: billingAccounts.workspaceId, set: { interval, updatedAt: now } });
  log.info("billing.interval_chosen", { workspaceId, interval });
  await syncBilling(db, workspaceId, gateway, { ...options, force: true });
}

/**
 * Bring the Workspace's Stripe subscription in step with its billable Sites
 * and interval. Does nothing before payment details are added, when nothing
 * changed, or above the automatically priced Sites (logged, for us to agree a price).
 */
export async function syncBilling(db: Db, workspaceId: string, gateway: BillingGateway | null, options: Options & { force?: boolean } = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (!account?.stripeSubscriptionId || account.status === "canceled" || !gateway) return;
  const quantity = await countBillable(db, workspaceId, now);
  if (quote(quantity, account.interval).kind === "custom") {
    log.warn("billing.custom_needed", { workspaceId, sites: quantity });
    return;
  }
  if (!options.force && account.quantity === quantity) return;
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

/** What Stripe told us: a finished Checkout links the subscription; later changes update its status and interval. */
export async function handleBillingEvent(db: Db, event: BillingEvent) {
  if (event.type === "ignored") return;
  if (event.type === "checkout-completed") {
    const values = { stripeCustomerId: event.customerId, stripeSubscriptionId: event.subscriptionId, status: "incomplete", quantity: null };
    await db
      .insert(billingAccounts)
      .values({ workspaceId: event.workspaceId, ...values })
      .onConflictDoUpdate({ target: billingAccounts.workspaceId, set: { ...values, updatedAt: new Date() } });
    log.info("billing.subscribed", { workspaceId: event.workspaceId });
    return;
  }
  const changed = await db
    .update(billingAccounts)
    .set({ status: event.status, ...(event.interval ? { interval: event.interval } : {}), updatedAt: new Date() })
    .where(eq(billingAccounts.stripeSubscriptionId, event.subscriptionId))
    .returning({ workspaceId: billingAccounts.workspaceId });
  if (changed.length === 0) log.warn("billing.event_unmatched", { status: event.status });
  else log.info("billing.status_changed", { workspaceId: changed[0].workspaceId, status: event.status });
}

/**
 * Mark a Site free until a time (such as the pilot's free first year), or
 * billed as usual again with null. For us to run (npm run billing:free-site), never Workspaces.
 */
export async function makeSiteFree(db: Db, subdomain: string, until: Date | null) {
  const updated = await db.update(sites).set({ freeUntil: until }).where(eq(sites.subdomain, subdomain)).returning({ id: sites.id, artistId: sites.artistId });
  if (updated.length === 0) throw new Error(`No Site has the address ${subdomain}`);
  const [owner] = await db.select({ workspaceId: artists.workspaceId }).from(artists).where(eq(artists.id, updated[0].artistId));
  log.info("billing.site_free", { siteId: updated[0].id, until: until?.toISOString() ?? null });
  await syncBillingAfterChange(db, owner.workspaceId);
}
