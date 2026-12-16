import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { aiPurchases, artists, billingAccounts, sites, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { billedSite } from "./billed-site";
import { checkStanding, paymentFailed, PAYMENT_FAILING, type StandingOptions } from "./standing";
import { stripeGateway, type BillingEvent, type BillingGateway } from "./gateway";
import { discountFor, isBillingInterval, quote, type BilledSites, type Plan } from "./pricing";

/**
 * Billing a Workspace (CONTEXT.md: Billed Site, Plan) through Stripe. The
 * bill is the Workspace's billed Sites (those not marked free for now), each
 * at its Plan's price, as src/billing/pricing.ts gives it. Owners add payment details on a
 * Stripe Checkout page; after that, Stripe's subscription quantity follows
 * the billed Sites, both when Sites come and go and once a day (so free
 * periods that end are billed). Only Workspace owners reach these, by route.
 */

type Options = { now?: Date };

export { billedSite };

async function countBilled(db: Pick<Db, "select">, workspaceId: string, now: Date): Promise<BilledSites> {
  const [row] = await db
    .select({
      standard: sql<number>`(count(*) filter (where ${sites.plan} = 'standard'))::int`,
      plus: sql<number>`(count(*) filter (where ${sites.plan} = 'plus'))::int`,
      pro: sql<number>`(count(*) filter (where ${sites.plan} = 'pro'))::int`,
    })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(artists.workspaceId, workspaceId), billedSite(now)));
  return row;
}

/** What Stripe bills for these Sites. */
const linesFor = (billedSites: BilledSites) => {
  const quantity = billedSites.standard + billedSites.plus + billedSites.pro;
  return { quantity, plusQuantity: billedSites.plus, proQuantity: billedSites.pro, discountPercent: discountFor(quantity) };
};

/** Create or change the Workspace's billing record. */
async function saveAccount(db: Pick<Db, "insert">, workspaceId: string, values: Partial<Omit<typeof billingAccounts.$inferInsert, "workspaceId">>) {
  await db
    .insert(billingAccounts)
    .values({ workspaceId, ...values })
    .onConflictDoUpdate({ target: billingAccounts.workspaceId, set: { ...values, updatedAt: new Date() } });
}

/** Stripe statuses after which the owner starts again with a new Checkout. */
export const ENDED: readonly (string | null)[] = ["canceled", "incomplete_expired"];

async function accountOf(db: Pick<Db, "select">, workspaceId: string) {
  const [row] = await db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspaceId));
  return row ?? null;
}

/** The billing screen: every Site with its Plan and any free period, how many are billed, the price, and the payment set-up. */
export async function billingForOwner(db: Db, workspaceId: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const [listed, account, billedSites] = await Promise.all([
    db
      .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistName: artists.name, freeUntil: sites.freeUntil, plan: sites.plan })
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
    billedSites: billedSites.standard + billedSites.plus + billedSites.pro,
    quote: quote(billedSites, interval),
    account: { interval, status: account?.status ?? null, hasPaymentDetails: Boolean(account?.stripeSubscriptionId) },
  };
}

/**
 * What one more Site on the Standard Plan does to the bill (#296: an owner
 * sees this before building a New Site): the bill now and with it, per month
 * or per year as the Workspace pays. A Site on the Plan costs this much
 * after any volume discount the extra Site brings.
 */
export async function priceOfAnotherSite(db: Db, workspaceId: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const [billed, account] = await Promise.all([countBilled(db, workspaceId, now), accountOf(db, workspaceId)]);
  const interval = account?.interval ?? "month";
  const after = quote({ ...billed, standard: billed.standard + 1 }, interval);
  return { before: quote(billed, interval), after };
}

/**
 * What moving one of the Workspace's Sites to another Plan does to the bill (#261: an owner sees this
 * before confirming): the bill now and after, per month or per year as the Workspace pays. A Site that is
 * free for now changes nothing until its free period ends (`billed` false).
 */
export async function priceOfPlanChange(db: Db, workspaceId: string, site: { plan: Plan; freeUntil: Date | null }, plan: Plan, options: Options = {}) {
  const now = options.now ?? new Date();
  const [billed, account] = await Promise.all([countBilled(db, workspaceId, now), accountOf(db, workspaceId)]);
  const interval = account?.interval ?? "month";
  const counted = !site.freeUntil || site.freeUntil <= now;
  const moved = counted && site.plan !== plan ? { ...billed, [site.plan]: billed[site.plan] - 1, [plan]: billed[plan] + 1 } : billed;
  return { before: quote(billed, interval), after: quote(moved, interval), siteCounts: counted };
}

/** The Workspace's Stripe customer, made the first time it pays for anything. */
export async function customerIdFor(db: Db, workspaceId: string, gateway: BillingGateway) {
  const account = await accountOf(db, workspaceId);
  if (account?.stripeCustomerId) return account.stripeCustomerId;
  const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, workspaceId));
  const customerId = await gateway.createCustomer({ name: workspace.name, workspaceId });
  await saveAccount(db, workspaceId, { stripeCustomerId: customerId });
  return customerId;
}

/** Start paying: a Stripe Checkout page for the billed Sites, making the Stripe customer the first time. */
export async function startCheckout(db: Db, workspaceId: string, gateway: BillingGateway, urls: { successUrl: string; cancelUrl: string }, options: Options = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (account?.stripeSubscriptionId && !ENDED.includes(account.status)) throw new WorkspaceError("billing-already-set-up");
  const interval = account?.interval ?? "month";
  const billedSites = await countBilled(db, workspaceId, now);
  const lines = linesFor(billedSites);
  if (quote(billedSites, interval).kind === "custom") throw new WorkspaceError("billing-custom");
  if (lines.quantity === 0) throw new WorkspaceError("billing-nothing-to-pay");
  const customerId = await customerIdFor(db, workspaceId, gateway);
  log.info("billing.checkout_started", { workspaceId, interval, quantity: lines.quantity, plusQuantity: lines.plusQuantity });
  return gateway.checkoutUrl({ customerId, workspaceId, interval, ...lines, ...urls });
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
  await saveAccount(db, workspaceId, { interval, quantity: null, plusQuantity: null, proQuantity: null });
  log.info("billing.interval_chosen", { workspaceId, interval });
  await syncBillingAfterChange(db, workspaceId, gateway);
}

/**
 * Bring the Workspace's Stripe subscription in step with its billed Sites,
 * their Plans and the interval. Does nothing before payment details are added, when nothing
 * changed, or above the automatically priced Sites (logged, for us to agree a price).
 */
export async function syncBilling(db: Db, workspaceId: string, gateway: BillingGateway | null, options: Options = {}) {
  const now = options.now ?? new Date();
  const account = await accountOf(db, workspaceId);
  if (!account?.stripeSubscriptionId || ENDED.includes(account.status) || !gateway) return;
  const billedSites = await countBilled(db, workspaceId, now);
  const { quantity, plusQuantity, proQuantity, discountPercent } = linesFor(billedSites);
  if (quote(billedSites, account.interval).kind === "custom") {
    log.warn("billing.custom_needed", { workspaceId, sites: quantity });
    return;
  }
  // Subscriptions from before Plans have no add-ons, so a missing count means none.
  if (account.quantity === quantity && (account.plusQuantity ?? 0) === plusQuantity && (account.proQuantity ?? 0) === proQuantity) return;
  await gateway.setSubscription({ subscriptionId: account.stripeSubscriptionId, interval: account.interval, quantity, plusQuantity, proQuantity, discountPercent });
  await db.update(billingAccounts).set({ quantity, plusQuantity, proQuantity, updatedAt: now }).where(eq(billingAccounts.workspaceId, workspaceId));
  log.info("billing.synced", { workspaceId, interval: account.interval, quantity, plusQuantity, proQuantity, previous: account.quantity, previousPlus: account.plusQuantity, previousPro: account.proQuantity });
}

/**
 * After a Site is added or removed, or changes Plan: sync, but never fail the change itself.
 * A sync that fails is logged and caught up by the daily run.
 */
export async function syncBillingAfterChange(db: Db, workspaceId: string, gateway: BillingGateway | null = stripeGateway()) {
  try {
    await syncBilling(db, workspaceId, gateway);
  } catch (error) {
    log.error("billing.sync_failed", error, { workspaceId });
  }
  // Every Site now free, say: a suspension for non-payment lifts. (Suspending waits for the webhook or the daily run, which email the owners.)
  try {
    await checkStanding(db, workspaceId, { liftOnly: true });
  } catch (error) {
    log.error("billing.standing_failed", error, { workspaceId });
  }
}

/** The daily run: every subscribed Workspace brought in step, so free periods that ended start being billed. */
export async function syncAllBilling(db: Db, gateway: BillingGateway | null, options: Options = {}) {
  // A Closed Workspace's bill stays as it was until its subscription ends (#274): no new charges.
  const subscribed = await db
    .select({ workspaceId: billingAccounts.workspaceId })
    .from(billingAccounts)
    .innerJoin(workspaces, eq(workspaces.id, billingAccounts.workspaceId))
    .where(and(isNotNull(billingAccounts.stripeSubscriptionId), isNull(workspaces.closedAt)));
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
export async function handleBillingEvent(db: Db, event: BillingEvent, options: Options & StandingOptions = {}) {
  if (event.type === "ignored") return;
  if (event.type === "payment-completed") {
    // A one-off payment: the AI site creator (#215), whose 30 days start now, or a step pack (#217), whose 12 months start now. Stripe may send this twice.
    const paid = await db
      .update(aiPurchases)
      .set({ status: "paid", activeFrom: options.now ?? new Date() })
      .where(and(eq(aiPurchases.checkoutId, event.checkoutId), eq(aiPurchases.status, "pending")))
      .returning({ id: aiPurchases.id, siteId: aiPurchases.siteId, kind: aiPurchases.kind });
    if (paid[0]) log.info("billing.purchase_paid", { purchaseId: paid[0].id, siteId: paid[0].siteId, kind: paid[0].kind });
    else {
      const [known] = await db.select({ id: aiPurchases.id }).from(aiPurchases).where(eq(aiPurchases.checkoutId, event.checkoutId));
      if (!known) log.warn("billing.event_unmatched", { event: "payment-completed" });
    }
    return;
  }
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
    await saveAccount(db, event.workspaceId, { stripeCustomerId: event.customerId, stripeSubscriptionId: event.subscriptionId, status: "incomplete", quantity: null, plusQuantity: null, proQuantity: null });
    log.info("billing.subscribed", { workspaceId: event.workspaceId });
    return;
  }
  const [before] = await db.select({ status: billingAccounts.status, statusAt: billingAccounts.statusAt }).from(billingAccounts).where(eq(billingAccounts.stripeSubscriptionId, event.subscriptionId));
  if (before?.statusAt && event.at && event.at < before.statusAt) {
    // Older than what we have: acting on it could suspend a Workspace that has since paid (#273).
    log.info("billing.event_stale", { status: event.status });
    return;
  }
  const values = { status: event.status, statusAt: event.at ?? null, ...(event.interval ? { interval: event.interval } : {}), updatedAt: new Date() };
  let changed = await db
    .update(billingAccounts)
    .set(values)
    .where(eq(billingAccounts.stripeSubscriptionId, event.subscriptionId))
    .returning({ workspaceId: billingAccounts.workspaceId });
  if (changed.length === 0 && event.customerId) {
    // Arrived before the Checkout: the customer is ours, the subscription not yet linked.
    changed = await db
      .update(billingAccounts)
      .set({ ...values, stripeSubscriptionId: event.subscriptionId, quantity: null, plusQuantity: null, proQuantity: null })
      .where(and(eq(billingAccounts.stripeCustomerId, event.customerId), or(isNull(billingAccounts.stripeSubscriptionId), inArray(billingAccounts.status, ["canceled", "incomplete_expired"]))))
      .returning({ workspaceId: billingAccounts.workspaceId });
  }
  if (changed.length === 0) {
    log.warn("billing.event_unmatched", { event: "subscription-changed", status: event.status });
    return;
  }
  const workspaceId = changed[0].workspaceId;
  log.info("billing.status_changed", { workspaceId, status: event.status });
  // A payment failing: the owners hear once, and see a banner while Stripe retries. Retries ending (or paying) changes the Workspace's standing (#273).
  if (PAYMENT_FAILING.includes(event.status) && !PAYMENT_FAILING.includes(before?.status ?? "")) await paymentFailed(db, workspaceId, options);
  await checkStanding(db, workspaceId, options);
}

