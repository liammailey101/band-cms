import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { sites } from "../db/schema";
import { billingForOwner, handleBillingEvent, setSiteFreeUntil, startCheckout } from "./billing";
import type { BillingGateway } from "./gateway";
import { setSitePlan, siteHasPlus, whatStopsOnStandard, type PlusFeature } from "./plan";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");

function fakeGateway() {
  const calls: string[] = [];
  const gateway: BillingGateway = {
    createCustomer: async () => "cus_1",
    async checkoutUrl({ quantity, plusQuantity, discountPercent }) {
      calls.push(`checkout ${quantity} plus ${plusQuantity} at ${discountPercent}%`);
      return "https://checkout.stripe.test/c/1";
    },
    paymentUrl: async () => ({ checkoutId: "cs_1", url: "https://checkout.stripe.test/c/1" }),
    portalUrl: async () => "https://billing.stripe.test/p/1",
    async setSubscription({ interval, quantity, plusQuantity, discountPercent }) {
      calls.push(`set ${interval} ${quantity} plus ${plusQuantity} at ${discountPercent}%`);
    },
    parseEvent() {
      throw new Error("not used");
    },
  };
  return { gateway, calls };
}

async function given(siteCount: number) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const made = [];
  for (let i = 0; i < siteCount; i++) made.push(await createSite(db, workspace.id, artist.id, { name: `Site ${i}`, subdomain: `site-${i}` }));
  return { workspace, artist, sites: made };
}

async function subscribe(workspaceId: string) {
  await handleBillingEvent(db, { type: "checkout-completed", workspaceId, customerId: "cus_1", subscriptionId: "sub_1" });
  await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval: "month" });
}

describe("a Site's Plan", () => {
  it("starts on Standard, and only the Plus check says whether it has Plus", async () => {
    const { workspace, sites: [site] } = await given(1);
    expect(await siteHasPlus(db, site.id)).toBe(false);
    await setSitePlan(db, workspace.id, site.id, "plus", null);
    expect(await siteHasPlus(db, site.id)).toBe(true);
    expect(await siteHasPlus(db, "00000000-0000-0000-0000-000000000000")).toBe(false);
  });

  it("bills a mix of Plans, with the volume discount counted over every Site", async () => {
    const { workspace, sites: made } = await given(10);
    await setSitePlan(db, workspace.id, made[0].id, "plus", null);
    await setSitePlan(db, workspace.id, made[1].id, "plus", null);
    const bill = await billingForOwner(db, workspace.id, { now });
    expect(bill.billedSites).toBe(10);
    expect(bill.quote).toMatchObject({
      discountPercent: 10,
      lines: [
        { plan: "standard", sites: 8, perSitePence: 1080 },
        { plan: "plus", sites: 2, perSitePence: 1530 },
      ],
      totalPence: 8 * 1080 + 2 * 1530,
    });
    expect(bill.sites.filter((s) => s.plan === "plus").map((s) => s.name)).toEqual(["Site 0", "Site 1"]);
  });

  it("sends Stripe the Plus Sites as the add-on at Checkout and whenever a Plan changes", async () => {
    const { workspace, sites: made } = await given(2);
    const { gateway, calls } = fakeGateway();
    await setSitePlan(db, workspace.id, made[0].id, "plus", gateway);
    await startCheckout(db, workspace.id, gateway, { successUrl: "x", cancelUrl: "y" }, { now });
    expect(calls).toEqual(["checkout 2 plus 1 at 0%"]);
    await subscribe(workspace.id);
    await setSitePlan(db, workspace.id, made[1].id, "plus", gateway);
    await setSitePlan(db, workspace.id, made[0].id, "standard", gateway);
    expect(calls.slice(1)).toEqual(["set month 2 plus 2 at 0%", "set month 2 plus 1 at 0%"]);
    // Choosing the Plan it already has changes nothing.
    await setSitePlan(db, workspace.id, made[0].id, "standard", gateway);
    expect(calls).toHaveLength(3);
  });

  it("refuses other Workspaces' Sites and Plans that don't exist", async () => {
    const { workspace, sites: [site] } = await given(1);
    const other = await givenWorkspace(db, { slug: "elsewhere" });
    await expect(setSitePlan(db, other.id, site.id, "plus", null)).rejects.toMatchObject({ code: "site-not-found" });
    await expect(setSitePlan(db, workspace.id, site.id, "gold", null)).rejects.toMatchObject({ code: "plan-invalid", field: "plan" });
  });

  it("lists what stops before moving back to Standard, stops it, and deletes nothing", async () => {
    const { workspace, sites: [site] } = await given(1);
    const stopped: string[] = [];
    const features: PlusFeature[] = [
      { name: "Audio player", whatStops: async () => ["The player on every Page"], stop: async (_tx, id) => void stopped.push(id) },
      { name: "Home takeover", whatStops: async () => [] },
    ];
    await setSitePlan(db, workspace.id, site.id, "plus", null, features);
    expect(await whatStopsOnStandard(db, site.id, features)).toEqual([{ feature: "Audio player", stops: ["The player on every Page"] }]);
    await setSitePlan(db, workspace.id, site.id, "standard", null, features);
    expect(stopped).toEqual([site.id]);
    expect(await db.select({ id: sites.id }).from(sites).where(eq(sites.id, site.id))).toHaveLength(1);
  });

  it("gives the pilot's free Sites Plus at no cost", async () => {
    const { workspace } = await given(1);
    await setSiteFreeUntil(db, "site-0", new Date("2027-12-10T00:00:00Z"), "plus");
    const bill = await billingForOwner(db, workspace.id, { now });
    expect(bill.sites[0]).toMatchObject({ plan: "plus" });
    expect(bill.billedSites).toBe(0);
  });
});
