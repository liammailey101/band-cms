import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { billingAccounts, sites, workspaces } from "../db/schema";
import type { Email } from "../email/mailer";
import { listOwnerPlatformLog } from "../platform/platform-log";
import { addPlatformStaff } from "../platform/platform-staff";
import { liftSuspensionAs, suspendWorkspaceAs } from "../platform/suspension";
import { handleBillingEvent } from "./billing";
import { checkAllStanding, checkStanding, workspaceStanding } from "./standing";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-15T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

function recordingMailer() {
  const sent: Email[] = [];
  return { sent, mailer: { send: async (email: Email) => void sent.push(email) } };
}

/** An invited Workspace with one billed Site and an owner, its payment details due `dueInDays` from now. */
async function given(dueInDays = -1) {
  const workspace = await givenWorkspace(db, { name: "Pilot", slug: "pilot" });
  await db.update(workspaces).set({ paymentDueBy: new Date(now.getTime() + dueInDays * DAY) }).where(eq(workspaces.id, workspace.id));
  await givenStaff(db, { workspaceId: workspace.id, email: "boss@example.com", isOwner: true });
  await givenStaff(db, { workspaceId: workspace.id, email: "designer@example.com" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "Band" });
  const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Band", subdomain: "band" }).returning();
  return { workspace, site };
}

const options = (mailer: ReturnType<typeof recordingMailer>["mailer"]) => ({ now, mailer, adminOrigin: "http://admin.bandcms.localhost:3000" });
const suspension = async (workspaceId: string) => (await db.select({ at: workspaces.suspendedAt, for: workspaces.suspendedFor }).from(workspaces).where(eq(workspaces.id, workspaceId)))[0];

describe("Suspended Workspaces (#273)", () => {
  it("suspends an invited Workspace once its 30 days to add payment are up, tells its owners, and lifts it when it pays", async () => {
    const { workspace } = await given(-1);
    const { sent, mailer } = recordingMailer();
    expect(await checkStanding(db, workspace.id, options(mailer))).toBe("suspended");
    expect(await suspension(workspace.id)).toEqual({ at: now, for: "payment" });
    expect(sent).toEqual([{ kind: "workspace-standing", standing: "suspended", to: "boss@example.com", workspaceName: "Pilot", link: "http://admin.bandcms.localhost:3000/pilot/billing" }]);
    expect((await listOwnerPlatformLog(db, workspace.id)).items[0].ownerSummary).toContain("suspended because payment hasn't been made");
    expect(await checkStanding(db, workspace.id, options(mailer))).toBeNull();

    await handleBillingEvent(db, { type: "checkout-completed", workspaceId: workspace.id, customerId: "cus_1", subscriptionId: "sub_1" }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval: "month" }, options(mailer));
    expect(await suspension(workspace.id)).toEqual({ at: null, for: null });
    expect(sent.at(-1)).toMatchObject({ standing: "lifted" });
  });

  it("leaves Workspaces alone while time is left, when every Site is free, and when made before invitations", async () => {
    const { workspace, site } = await given(5);
    expect(await checkStanding(db, workspace.id, { now })).toBeNull();
    await db.update(workspaces).set({ paymentDueBy: new Date(now.getTime() - DAY) }).where(eq(workspaces.id, workspace.id));
    await db.update(sites).set({ freeUntil: new Date(now.getTime() + 300 * DAY) }).where(eq(sites.id, site.id));
    expect(await checkStanding(db, workspace.id, { now })).toBeNull();
    const old = await givenWorkspace(db, { slug: "old" });
    const artist = await givenArtist(db, { workspaceId: old.id, name: "Old" });
    await db.insert(sites).values({ artistId: artist.id, name: "Old", subdomain: "old" });
    expect(await checkAllStanding(db, { now })).toEqual({ suspended: 0, lifted: 0 });
  });

  it("emails owners when a payment fails, shows it while Stripe retries, and suspends when the retries end", async () => {
    const { workspace } = await given(-40);
    const { sent, mailer } = recordingMailer();
    await handleBillingEvent(db, { type: "checkout-completed", workspaceId: workspace.id, customerId: "cus_1", subscriptionId: "sub_1" }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval: "month" }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "past_due", interval: "month" }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "past_due", interval: "month" }, options(mailer));
    expect(sent.map((e) => "standing" in e && e.standing)).toEqual(["payment-failed"]);
    expect(await workspaceStanding(db, workspace.id)).toEqual({ suspendedFor: null, paymentFailing: true });

    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "unpaid", interval: "month" }, options(mailer));
    expect(await workspaceStanding(db, workspace.id)).toEqual({ suspendedFor: "payment", paymentFailing: false });
    expect(sent.map((e) => "standing" in e && e.standing)).toEqual(["payment-failed", "suspended"]);
  });

  it("ignores a Stripe event older than the status it has, so a late failure can't suspend a Workspace that has paid", async () => {
    const { workspace } = await given(-40);
    const { mailer } = recordingMailer();
    const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
    await handleBillingEvent(db, { type: "checkout-completed", workspaceId: workspace.id, customerId: "cus_1", subscriptionId: "sub_1" }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "active", interval: "month", at: at(10) }, options(mailer));
    await handleBillingEvent(db, { type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "unpaid", interval: "month", at: at(5) }, options(mailer));
    expect(await workspaceStanding(db, workspace.id)).toEqual({ suspendedFor: null, paymentFailing: false });
  });

  it("never suspends after a billing change, only lifts", async () => {
    const { workspace } = await given(-1);
    expect(await checkStanding(db, workspace.id, { now, liftOnly: true })).toBeNull();
    expect((await suspension(workspace.id)).for).toBeNull();
  });

  it("finds Workspaces to suspend and lift in the daily run", async () => {
    const { workspace, site } = await given(-1);
    expect(await checkAllStanding(db, { now })).toEqual({ suspended: 1, lifted: 0 });
    await db.update(sites).set({ freeUntil: new Date(now.getTime() + DAY) }).where(eq(sites.id, site.id));
    expect(await checkAllStanding(db, { now })).toEqual({ suspended: 0, lifted: 1 });
  });

  it("lets a Platform owner suspend by hand, which paying doesn't lift, and lift it", async () => {
    const { workspace } = await given(10);
    const owner = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, { script: "test" });
    await expect(liftSuspensionAs(db, owner, { workspaceId: workspace.id, reason: "x" })).rejects.toMatchObject({ code: "not-suspended" });
    await suspendWorkspaceAs(db, owner, { workspaceId: workspace.id, reason: "Abuse report" });
    expect((await suspension(workspace.id)).for).toBe("by-hand");
    await expect(suspendWorkspaceAs(db, owner, { workspaceId: workspace.id, reason: "Again" })).rejects.toMatchObject({ code: "already-suspended" });
    await db.update(workspaces).set({ paymentDueBy: null }).where(eq(workspaces.id, workspace.id));
    expect(await checkStanding(db, workspace.id, { now })).toBeNull();
    expect((await suspension(workspace.id)).for).toBe("by-hand");
    await liftSuspensionAs(db, owner, { workspaceId: workspace.id, reason: "Sorted" });
    expect(await suspension(workspace.id)).toEqual({ at: null, for: null });
    expect((await listOwnerPlatformLog(db, workspace.id)).items.map((e) => e.reason)).toEqual(["Sorted", "Abuse report"]);
    const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "S", role: "support" }, { script: "test" });
    await expect(suspendWorkspaceAs(db, support, { workspaceId: workspace.id, reason: "x" })).rejects.toMatchObject({ code: "not-found" });
  });
});
