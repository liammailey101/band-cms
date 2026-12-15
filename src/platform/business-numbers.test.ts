import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { aiPurchases, billingAccounts, mrrSnapshots, platformLog, sites, workspaces } from "../db/schema";
import { eq } from "drizzle-orm";
import { quote, type Plan } from "../billing/pricing";
import { businessNumbers, mrrHistory, snapshotMrr } from "./business-numbers";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
let siteCount = 0;

/** A Workspace with Sites on these Plans (free until the given dates, if any), and a Stripe status. */
async function given(name: string, plans: { plan: Plan; freeUntil?: Date }[], billing: { status: string | null; interval?: "month" | "year" } | null, extra: Partial<typeof workspaces.$inferInsert> = {}) {
  const workspace = await givenWorkspace(db, { name, slug: name.toLowerCase().replace(/\W+/g, "-") });
  // Made in the month under test, whatever today is.
  await db.update(workspaces).set({ createdAt: new Date("2026-12-01T09:00:00Z"), ...extra }).where(eq(workspaces.id, workspace.id));
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: `${name} band` });
  const made = [];
  for (const { plan, freeUntil } of plans) {
    siteCount += 1;
    const [site] = await db.insert(sites).values({ artistId: artist.id, name: `Site ${siteCount}`, subdomain: `site-${siteCount}`, plan, freeUntil: freeUntil ?? null }).returning();
    made.push(site);
  }
  if (billing) await db.insert(billingAccounts).values({ workspaceId: workspace.id, status: billing.status, interval: billing.interval ?? "month" });
  return { workspace, sites: made };
}

describe("business numbers (#278)", () => {
  it("adds up a seeded set of Workspaces", async () => {
    // Paying monthly: 2 Standard + 1 Pro = £12 + £12 + £22 = £46.
    const paying = await given("Paying", [{ plan: "standard" }, { plan: "standard" }, { plan: "pro" }], { status: "active" }, { createdAt: new Date("2026-12-02T09:00:00Z") });
    // Paying yearly: 1 Plus, a twelfth of the yearly price.
    await given("Yearly", [{ plan: "plus" }], { status: "active", interval: "year" });
    // Free Sites only: no MRR, two free Sites, one ending within 30 days.
    await given("Pilot", [{ plan: "pro", freeUntil: new Date(now.getTime() + 10 * DAY) }, { plan: "pro", freeUntil: new Date(now.getTime() + 200 * DAY) }], null);
    // Not paying: Suspended this month, and a Closed one.
    const unpaid = await given("Unpaid", [{ plan: "standard" }], { status: "unpaid" }, { suspendedAt: new Date("2026-12-10T00:00:00Z"), suspendedFor: "payment" });
    const gone = await given("Gone", [{ plan: "standard" }], { status: "canceled" }, { closedAt: new Date("2026-12-11T00:00:00Z") });
    // Movements come from the Platform log: a suspension since lifted still counts.
    const logged = (workspaceId: string, name: string, kind: "workspace.suspended" | "workspace.closed" | "workspace.lifted", at: string) =>
      db.insert(platformLog).values({ actorName: "Billing", kind, summary: kind, workspaceId, workspaceName: name, at: new Date(at) });
    await logged(unpaid.workspace.id, "Unpaid", "workspace.suspended", "2026-12-10T00:00:00Z");
    await logged(paying.workspace.id, "Paying", "workspace.suspended", "2026-12-03T00:00:00Z");
    await logged(paying.workspace.id, "Paying", "workspace.lifted", "2026-12-04T00:00:00Z");
    await logged(gone.workspace.id, "Gone", "workspace.closed", "2026-12-11T00:00:00Z");
    await logged(gone.workspace.id, "Gone", "workspace.suspended", "2026-11-11T00:00:00Z");
    await db.insert(aiPurchases).values([
      { siteId: paying.sites[2].id, kind: "creator", status: "paid", activeFrom: new Date("2026-12-05T00:00:00Z") },
      { siteId: paying.sites[2].id, kind: "steps", status: "paid", activeFrom: new Date("2026-12-06T00:00:00Z") },
      { siteId: paying.sites[2].id, kind: "creator", status: "free", activeFrom: new Date("2026-12-06T00:00:00Z") },
      { siteId: paying.sites[2].id, kind: "steps", status: "paid", activeFrom: new Date("2026-11-06T00:00:00Z") },
    ]);

    const numbers = await businessNumbers(db, now);
    const yearly = quote({ standard: 0, plus: 1, pro: 0 }, "year");
    const yearlyPlus = yearly.kind === "priced" ? Math.round(yearly.totalPence / 12) : 0;
    expect(yearlyPlus).toBeGreaterThan(0);
    expect(numbers.mrr.payingWorkspaces).toBe(2);
    expect(numbers.mrr.mrrPence).toBe(4600 + yearlyPlus);
    expect(numbers.mrr.billed).toEqual({ standard: 3, plus: 1, pro: 1 });
    expect(numbers.free.map((s) => s.workspaceName)).toEqual(["Pilot", "Pilot"]);
    expect(numbers.ending).toHaveLength(1);
    expect(numbers.movements).toEqual({ made: 5, suspended: 2, closed: 1 });
    expect(numbers.oneOff).toEqual({ creators: 1, packs: 1, pence: 14900 + 1000 });
    // AI income also counts each Pro Site billed by the month's end (the Paying one, and the Pilot's first, whose free period ends on the 25th): 2 × £5.
    expect(numbers.ai).toEqual({ spentMicroUsd: 0, incomePence: 14900 + 1000 + 2 * 500 });
  });

  it("keeps the month's MRR from the daily run, the last run winning, and shows the last 12 months", async () => {
    await given("Paying", [{ plan: "standard" }], { status: "active" });
    await db.insert(mrrSnapshots).values({ month: "2026-06", mrrPence: 999, payingWorkspaces: 1, billedStandard: 1, billedPlus: 0, billedPro: 0 });
    await snapshotMrr(db, new Date("2026-11-20T00:00:00Z"));
    await given("Second", [{ plan: "standard" }], { status: "active" });
    await snapshotMrr(db, new Date("2026-11-30T23:00:00Z"));
    const history = await mrrHistory(db, now);
    expect(history.map((h) => h.month.key)).toEqual(["2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"]);
    expect(history.find((h) => h.month.key === "2026-06")?.mrrPence).toBe(999);
    expect(history.find((h) => h.month.key === "2026-11")?.mrrPence).toBe(2400);
    expect(history.find((h) => h.month.key === "2026-10")?.mrrPence).toBeNull();
  });
});
