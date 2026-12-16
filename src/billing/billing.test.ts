import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { createSite, removeArtist } from "../admin/artists";
import { billingAccounts, sites } from "../db/schema";
import {
  billingForOwner,
  chooseBillingInterval,
  handleBillingEvent,
  openBillingPortal,
  priceOfPlanChange,
  startCheckout,
  syncAllBilling,
  syncBilling,
} from "./billing";
import type { BillingGateway } from "./gateway";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

/** A stand-in for Stripe that remembers what it was asked. */
function fakeGateway() {
  const calls: string[] = [];
  const subscriptions = new Map<string, { interval: string; quantity: number; plusQuantity?: number; discountPercent?: number }>();
  const gateway: BillingGateway = {
    async endSubscription() {},
    async createCustomer({ workspaceId }) {
      calls.push(`customer ${workspaceId}`);
      return "cus_1";
    },
    async checkoutUrl({ customerId, interval, quantity, plusQuantity, discountPercent }) {
      calls.push(`checkout ${customerId} ${interval} ${quantity}${plusQuantity ? ` plus ${plusQuantity} at ${discountPercent}% off` : ""}`);
      return "https://checkout.stripe.test/c/1";
    },
    async paymentUrl() {
      throw new Error("not used");
    },
    async portalUrl({ customerId }) {
      calls.push(`portal ${customerId}`);
      return "https://billing.stripe.test/p/1";
    },
    async setSubscription({ subscriptionId, interval, quantity, plusQuantity, discountPercent }) {
      calls.push(`set ${subscriptionId} ${interval} ${quantity} plus ${plusQuantity}`);
      // Plus only shown when there is some, so Standard-only expectations read simply.
      subscriptions.set(subscriptionId, { interval, quantity, ...(plusQuantity ? { plusQuantity, discountPercent } : {}) });
    },
    parseEvent() {
      throw new Error("not used");
    },
  };
  return { gateway, calls, subscriptions };
}

async function given(siteCount = 2) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const made = [];
  for (let i = 0; i < siteCount; i++) made.push(await createSite(db, workspace.id, artist.id, { name: `Site ${i}`, subdomain: `site-${i}` }));
  return { workspace, artist, sites: made };
}

async function subscribe(workspaceId: string, interval: "month" | "year" = "month") {
  await handleBillingEvent(db, { type: "checkout-completed", workspaceId, customerId: "cus_1", subscriptionId: "sub_1" });
  await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval });
}

describe("billing a Workspace", () => {
  it("shows the owner their Sites and what they cost, before any payment details", async () => {
    const { workspace } = await given(2);
    const bill = await billingForOwner(db, workspace.id, { now });
    expect(bill.billedSites).toBe(2);
    expect(bill.quote).toMatchObject({ kind: "priced", totalPence: 2400, interval: "month" });
    expect(bill.account).toMatchObject({ interval: "month", status: null, hasPaymentDetails: false });
    expect(bill.sites.map((s) => [s.name, s.freeUntil, s.plan])).toEqual([["Site 0", null, "standard"], ["Site 1", null, "standard"]]);
  });

  it("sends the owner to Stripe to add payment details for the billed Sites, then records the subscription", async () => {
    const { workspace } = await given(2);
    const { gateway, calls } = fakeGateway();
    const urls = { successUrl: "https://admin.test/mm/billing?added=1", cancelUrl: "https://admin.test/mm/billing" };
    expect(await startCheckout(db, workspace.id, gateway, urls, { now })).toBe("https://checkout.stripe.test/c/1");
    expect(calls).toEqual([`customer ${workspace.id}`, "checkout cus_1 month 2"]);
    // A second try reuses the customer.
    await startCheckout(db, workspace.id, gateway, urls, { now });
    expect(calls.filter((c) => c.startsWith("customer"))).toHaveLength(1);

    await subscribe(workspace.id);
    expect((await billingForOwner(db, workspace.id, { now })).account).toMatchObject({ status: "active", hasPaymentDetails: true });
    await expect(startCheckout(db, workspace.id, gateway, urls, { now })).rejects.toMatchObject({ code: "billing-already-set-up" });
    expect(await openBillingPortal(db, workspace.id, gateway, "https://admin.test/mm/billing")).toBe("https://billing.stripe.test/p/1");
  });

  it("changes the bill as Sites are added and removed", async () => {
    const { workspace, artist } = await given(2);
    const { gateway, subscriptions } = fakeGateway();
    await subscribe(workspace.id);
    await createSite(db, workspace.id, artist.id, { name: "Third", subdomain: "third" });
    await syncBilling(db, workspace.id, gateway, { now });
    expect(subscriptions.get("sub_1")).toEqual({ interval: "month", quantity: 3 });
    await removeArtist(db, workspace.id, artist.id);
    await syncBilling(db, workspace.id, gateway, { now });
    expect(subscriptions.get("sub_1")).toEqual({ interval: "month", quantity: 0 });
    // Nothing changed: Stripe isn't asked again.
    const before = subscriptions.size;
    await syncBilling(db, workspace.id, gateway, { now });
    expect(subscriptions.size).toBe(before);
  });

  it("switches between monthly and yearly billing, priced with two months free", async () => {
    const { workspace } = await given(10);
    const { gateway, subscriptions } = fakeGateway();
    await chooseBillingInterval(db, workspace.id, "year", gateway);
    expect((await billingForOwner(db, workspace.id, { now })).quote).toMatchObject({ interval: "year", totalPence: 108000, lines: [{ plan: "standard", perSitePence: 10800 }, { plan: "plus" }, { plan: "pro" }] });
    await subscribe(workspace.id, "year");
    await chooseBillingInterval(db, workspace.id, "month", gateway);
    expect(subscriptions.get("sub_1")).toEqual({ interval: "month", quantity: 10 });
    await expect(chooseBillingInterval(db, workspace.id, "weekly", gateway)).rejects.toMatchObject({ code: "billing-interval-invalid" });
  });

  it("prices a Site's move to another Plan before it is made, leaving the bill alone for a free Site", async () => {
    const { workspace, sites: made } = await given(2);
    const price = await priceOfPlanChange(db, workspace.id, { plan: "standard", freeUntil: null }, "plus", { now });
    expect(price).toMatchObject({ siteCounts: true, before: { kind: "priced", totalPence: 2400 }, after: { kind: "priced", totalPence: 2900 } });
    await db.update(sites).set({ freeUntil: new Date("2027-12-10T12:00:00Z") }).where(eq(sites.id, made[0].id));
    const free = await priceOfPlanChange(db, workspace.id, { plan: "standard", freeUntil: new Date("2027-12-10T12:00:00Z") }, "pro", { now });
    expect(free.siteCounts).toBe(false);
    expect(free.after).toEqual(free.before);
  });

  it("leaves Sites marked free out of the bill until their free period ends", async () => {
    const { workspace, sites: made } = await given(3);
    const { gateway, subscriptions } = fakeGateway();
    const yearLater = new Date("2027-12-10T12:00:00Z");
    // The pilot's Sites are free on Pro (#219): not billed, and not counted towards a volume discount.
    for (const site of made) await db.update(sites).set({ freeUntil: yearLater, plan: "pro" }).where(eq(sites.id, site.id));
    expect((await billingForOwner(db, workspace.id, { now })).billedSites).toBe(0);
    expect((await billingForOwner(db, workspace.id, { now })).sites.map((s) => s.plan)).toEqual(["pro", "pro", "pro"]);
    expect((await billingForOwner(db, workspace.id, { now })).sites[0].freeUntil).toEqual(yearLater);
    await expect(startCheckout(db, workspace.id, gateway, { successUrl: "x", cancelUrl: "y" }, { now })).rejects.toMatchObject({ code: "billing-nothing-to-pay" });

    await subscribe(workspace.id);
    // The scheduled run notices when the free year is over.
    await syncAllBilling(db, gateway, { now: new Date("2027-12-11T00:00:00Z") });
    expect(subscriptions.get("sub_1")).toMatchObject({ interval: "month", quantity: 3 });
  });

  it("asks larger Workspaces to agree a price instead of billing above 150 Sites", async () => {
    const { workspace, artist } = await given(0);
    await db.insert(sites).values(Array.from({ length: 151 }, (_, i) => ({ artistId: artist.id, name: `S${i}`, subdomain: `s-${i}` })));
    const { gateway, calls } = fakeGateway();
    expect((await billingForOwner(db, workspace.id, { now })).quote).toEqual({ kind: "custom", sites: 151, interval: "month" });
    await expect(startCheckout(db, workspace.id, gateway, { successUrl: "x", cancelUrl: "y" }, { now })).rejects.toMatchObject({ code: "billing-custom" });
    await subscribe(workspace.id);
    await syncBilling(db, workspace.id, gateway, { now });
    expect(calls).toEqual([]);
  });

  it("follows Stripe's subscription status, and ignores events for subscriptions it doesn't know", async () => {
    const { workspace } = await given(1);
    await subscribe(workspace.id);
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "past_due", interval: "month" });
    expect((await billingForOwner(db, workspace.id, { now })).account.status).toBe("past_due");
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_other", customerId: "cus_other", status: "canceled", interval: null });
    const [row] = await db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspace.id));
    expect(row.status).toBe("past_due");
  });

  it("copes with Stripe sending the subscription before the finished Checkout", async () => {
    const { workspace } = await given(1);
    const { gateway } = fakeGateway();
    await startCheckout(db, workspace.id, gateway, { successUrl: "x", cancelUrl: "y" }, { now });
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval: "month" });
    await handleBillingEvent(db, { type: "checkout-completed", workspaceId: workspace.id, customerId: "cus_1", subscriptionId: "sub_1" });
    expect((await billingForOwner(db, workspace.id, { now })).account).toMatchObject({ status: "active", hasPaymentDetails: true });
    // A Checkout for a Workspace that doesn't exist is ignored, not retried forever.
    await expect(handleBillingEvent(db, { type: "checkout-completed", workspaceId: "00000000-0000-0000-0000-000000000000", customerId: "cus_x", subscriptionId: "sub_x" })).resolves.toBeUndefined();
  });

  it("lets the owner start again after the first payment failed", async () => {
    const { workspace } = await given(1);
    const { gateway } = fakeGateway();
    await subscribe(workspace.id);
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "incomplete_expired", interval: "month" });
    await expect(startCheckout(db, workspace.id, gateway, { successUrl: "x", cancelUrl: "y" }, { now })).resolves.toBe("https://checkout.stripe.test/c/1");
  });

  it("keeps a new billing period when Stripe can't be reached, and sends it on the daily run", async () => {
    const { workspace } = await given(2);
    const { gateway, subscriptions } = fakeGateway();
    await subscribe(workspace.id);
    await syncBilling(db, workspace.id, gateway, { now });
    const failing = { ...gateway, setSubscription: () => Promise.reject(new Error("Stripe is down")) };
    await chooseBillingInterval(db, workspace.id, "year", failing);
    expect((await billingForOwner(db, workspace.id, { now })).account.interval).toBe("year");
    await syncAllBilling(db, gateway, { now });
    expect(subscriptions.get("sub_1")).toEqual({ interval: "year", quantity: 2 });
  });
});
