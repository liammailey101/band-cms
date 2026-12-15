import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import type { PlusFeature } from "../billing/plan";
import { sites } from "../db/schema";
import { listOwnerPlatformLog, listPlatformLog } from "./platform-log";
import { addPlatformStaff } from "./platform-staff";
import { setSiteBillingAs } from "./site-billing";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-15T12:00:00Z");

/** A Plus feature that records starts and stops, and says it would stop something. */
function recordingFeature() {
  const calls: string[] = [];
  const feature: PlusFeature = {
    name: "Countdown",
    start: async (_tx, siteId) => void calls.push(`start ${siteId}`),
    stop: async (_tx, siteId) => void calls.push(`stop ${siteId}`),
    whatStops: async () => ["The Countdown on Launch"],
  } as PlusFeature;
  return { feature, calls };
}

async function given() {
  const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
  const workspace = await givenWorkspace(db, { name: "Midnight Mango", slug: "midnight-mango" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Undertones", subdomain: "undertones" }).returning();
  return { owner, workspace, site };
}

const base = { freeUntil: "", plan: "standard", reason: "Pilot", confirmedStandard: false };

describe("free periods and Plans from the Platform admin", () => {
  it("makes a Site free until a UK date on Pro, starting Plus features, and tells the owners why", async () => {
    const { owner, workspace, site } = await given();
    const { feature, calls } = recordingFeature();
    await setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id, plan: "pro", freeUntil: "2027-12-10", reason: "Pilot: first year free" }, { now, gateway: null, features: [feature] });
    const [after] = await db.select().from(sites).where(eq(sites.id, site.id));
    expect(after).toMatchObject({ plan: "pro", freeUntil: new Date("2027-12-10T00:00:00Z") });
    expect(calls).toEqual([`start ${site.id}`]);
    expect((await listOwnerPlatformLog(db, workspace.id)).items).toEqual([
      expect.objectContaining({ ownerSummary: "Band CMS made Undertones free until 10 December 2027 and put it on Pro (was Standard)", reason: "Pilot: first year free" }),
    ]);
    expect((await listPlatformLog(db, {})).items.find((e) => e.kind === "site.billing_changed")?.summary).toBe("Made Undertones free until 10 December 2027 and put it on Pro (was Standard) (undertones)");
  });

  it("bills a Site as usual again with no date", async () => {
    const { owner, workspace, site } = await given();
    await db.update(sites).set({ freeUntil: new Date("2027-12-10T00:00:00Z") }).where(eq(sites.id, site.id));
    await setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id }, { now, gateway: null, features: [] });
    expect((await db.select().from(sites).where(eq(sites.id, site.id)))[0].freeUntil).toBeNull();
    expect((await listOwnerPlatformLog(db, workspace.id)).items[0].ownerSummary).toBe("Band CMS made Undertones billed as usual again");
  });

  it("moves a Site back to Standard only once confirmed, stopping its Plus features", async () => {
    const { owner, workspace, site } = await given();
    await db.update(sites).set({ plan: "plus" }).where(eq(sites.id, site.id));
    const { feature, calls } = recordingFeature();
    const change = { ...base, workspaceId: workspace.id, siteId: site.id, plan: "standard", reason: "Pilot over" };
    await expect(setSiteBillingAs(db, owner, change, { now, gateway: null, features: [feature] })).rejects.toMatchObject({ code: "standard-needs-confirming", field: "confirmedStandard" });
    expect(calls).toEqual([]);
    expect((await db.select().from(sites).where(eq(sites.id, site.id)))[0].plan).toBe("plus");
    expect(await setSiteBillingAs(db, owner, { ...change, confirmedStandard: true }, { now, gateway: null, features: [feature] })).toBe(true);
    expect(calls).toEqual([`stop ${site.id}`]);
  });

  it("asks for confirmation leaving Pro even when no Plus feature is in use, but not between Plus and Pro", async () => {
    const { owner, workspace, site } = await given();
    await db.update(sites).set({ plan: "pro" }).where(eq(sites.id, site.id));
    const change = { ...base, workspaceId: workspace.id, siteId: site.id, reason: "Change" };
    await expect(setSiteBillingAs(db, owner, { ...change, plan: "standard" }, { now, gateway: null, features: [] })).rejects.toMatchObject({ code: "standard-needs-confirming" });
    expect(await setSiteBillingAs(db, owner, { ...change, plan: "plus" }, { now, gateway: null, features: [] })).toBe(true);
  });

  it("logs nothing when nothing changes", async () => {
    const { owner, workspace, site } = await given();
    expect(await setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id }, { now, gateway: null, features: [] })).toBe(false);
    expect((await listOwnerPlatformLog(db, workspace.id)).items).toEqual([]);
  });

  it("needs a reason and a future date, a Site of that Workspace, and a Platform owner", async () => {
    const { owner, workspace, site } = await given();
    const other = await givenWorkspace(db, { name: "Other", slug: "other" });
    const opts = { now, gateway: null, features: [] };
    await expect(setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id, reason: " " }, opts)).rejects.toMatchObject({ code: "reason-missing", field: "reason" });
    await expect(setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id, freeUntil: "2026-12-01" }, opts)).rejects.toMatchObject({ code: "date-not-future" });
    await expect(setSiteBillingAs(db, owner, { ...base, workspaceId: workspace.id, siteId: site.id, freeUntil: "2026-02-30" }, opts)).rejects.toMatchObject({ code: "date-invalid" });
    await expect(setSiteBillingAs(db, owner, { ...base, workspaceId: other.id, siteId: site.id }, opts)).rejects.toMatchObject({ code: "site-not-found" });
    const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "S", role: "support" }, TEST_ACTOR);
    await expect(setSiteBillingAs(db, support, { ...base, workspaceId: workspace.id, siteId: site.id, plan: "pro" }, opts)).rejects.toMatchObject({ code: "not-found" });
  });
});
