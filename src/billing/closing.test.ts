import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { billingAccounts, sites, workspaces } from "../db/schema";
import type { Email } from "../email/mailer";
import type { MediaStorage } from "../media/storage";
import { closeWorkspaceAs, exportClosedArtistAs, reopenWorkspaceAs } from "../platform/closed-workspaces";
import { listOwnerPlatformLog, listPlatformLog } from "../platform/platform-log";
import { addPlatformStaff } from "../platform/platform-staff";
import { closeAndDeleteDue, closeOwnWorkspace, closesOn, closeWorkspace } from "./closing";
import type { BillingGateway } from "./gateway";

const db = useTestDb({ beforeEach, afterAll });
const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-15T12:00:00Z");

function fakes() {
  const sent: Email[] = [];
  const ended: { subscriptionId: string; when: string }[] = [];
  const deleted: string[] = [];
  const gateway = { endSubscription: async (input: { subscriptionId: string; when: string }) => void ended.push(input) } as unknown as BillingGateway;
  const storage = { deleteFolder: async (prefix: string) => void deleted.push(prefix) } as unknown as MediaStorage;
  return { sent, ended, deleted, gateway, storage, options: { now, gateway, mailer: { send: async (email: Email) => void sent.push(email) }, adminOrigin: "http://admin.test" } };
}

async function given() {
  const workspace = await givenWorkspace(db, { name: "Pilot Co", slug: "pilot" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "boss@example.com", name: "Boss", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "Band" });
  await db.insert(billingAccounts).values({ workspaceId: workspace.id, stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active" });
  return { workspace, owner, artist, signedIn: { staff: owner, workspace } };
}

const closedAt = async (id: string) => (await db.select({ closedAt: workspaces.closedAt }).from(workspaces).where(eq(workspaces.id, id)))[0]?.closedAt;

describe("Closed Workspaces (#274)", () => {
  it("lets an owner close theirs by typing its name: billing ends with the period, owners are told when it is deleted", async () => {
    const { workspace, signedIn } = await given();
    const { sent, ended, options } = fakes();
    await expect(closeOwnWorkspace(db, signedIn, "Pilot", options)).rejects.toMatchObject({ code: "close-name-wrong", field: "confirmName" });
    await closeOwnWorkspace(db, signedIn, " pilot co ", options);
    expect(await closedAt(workspace.id)).toEqual(now);
    expect(ended).toEqual([{ subscriptionId: "sub_1", when: "period-end" }]);
    expect(sent).toEqual([expect.objectContaining({ standing: "closed", to: "boss@example.com", on: "15 March 2027" })]);
    expect((await listOwnerPlatformLog(db, workspace.id)).items[0].ownerSummary).toContain("Boss closed it on Billing");
  });

  it("lets a Platform owner close with a reason and reopen within 90 days, but not after", async () => {
    const { workspace } = await given();
    const { ended, options } = fakes();
    const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, { script: "test" });
    await expect(closeWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Asked by email", understood: false }, options)).rejects.toMatchObject({ code: "close-not-confirmed" });
    await closeWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Asked by email", understood: true }, options);
    await expect(closeWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Again", understood: true }, options)).rejects.toMatchObject({ code: "workspace-closed" });
    await reopenWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Changed their mind" }, { ...options, now: new Date(now.getTime() + 89 * DAY) });
    expect(await closedAt(workspace.id)).toBeNull();
    expect(ended.at(-1)).toEqual({ subscriptionId: "sub_1", when: "carry-on" });
    await closeWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Gone", understood: true }, options);
    await expect(reopenWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Too late" }, { ...options, now: new Date(now.getTime() + 91 * DAY) })).rejects.toMatchObject({ code: "reopen-too-late" });
    const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "S", role: "support" }, { script: "test" });
    await expect(reopenWorkspaceAs(db, support, { workspaceId: workspace.id, reason: "x" }, options)).rejects.toMatchObject({ code: "not-found" });
  });

  it("lets a Platform owner download a Closed Workspace's Artist export, logged, and not an open one's", async () => {
    const { workspace, artist } = await given();
    const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, { script: "test" });
    const { sent, options } = fakes();
    const input = { workspaceId: workspace.id, artistId: artist.id, reason: "Customer asked for their content" };
    await expect(exportClosedArtistAs(db, ll, input, options)).rejects.toMatchObject({ code: "workspace-not-closed" });
    await db.update(workspaces).set({ closedAt: new Date() }).where(eq(workspaces.id, workspace.id));
    await expect(exportClosedArtistAs(db, ll, { ...input, reason: "" }, options)).rejects.toMatchObject({ code: "reason-missing" });
    const exported = await exportClosedArtistAs(db, ll, input, options);
    expect(sent).toEqual([expect.objectContaining({ standing: "exported", to: "boss@example.com", reason: "Customer asked for their content" })]);
    expect(exported.filename).toMatch(/\.zip$/);
    await exported.stream.cancel();
    expect((await listOwnerPlatformLog(db, workspace.id)).items[0].ownerSummary).toBe("Band CMS downloaded Band's export from your closed Workspace, to pass on to you.");
  });

  it("warns owners of a Workspace Suspended for non-payment at 5 months and a week before 6, then closes it", async () => {
    const { workspace } = await given();
    await db.update(workspaces).set({ suspendedAt: new Date("2026-06-15T12:00:00Z"), suspendedFor: "payment" }).where(eq(workspaces.id, workspace.id));
    const { sent, storage, options } = fakes();
    const at = (iso: string) => ({ ...options, now: new Date(iso) });
    expect(await closeAndDeleteDue(db, storage, at("2026-11-14T12:00:00Z"))).toEqual({ warned: 0, closed: 0, deleted: 0, failed: 0 });
    expect(await closeAndDeleteDue(db, storage, at("2026-11-16T12:00:00Z"))).toMatchObject({ warned: 1 });
    expect(await closeAndDeleteDue(db, storage, at("2026-11-20T12:00:00Z"))).toMatchObject({ warned: 0 });
    expect(await closeAndDeleteDue(db, storage, at("2026-12-09T12:00:00Z"))).toMatchObject({ warned: 1 });
    expect(sent.map((e) => "on" in e && e.on)).toEqual(["15 December 2026", "15 December 2026"]);
    expect(await closeAndDeleteDue(db, storage, at("2026-12-15T12:00:00Z"))).toMatchObject({ closed: 1 });
    expect(await closedAt(workspace.id)).toEqual(new Date("2026-12-15T12:00:00Z"));
    expect(closesOn(new Date("2026-08-31T09:00:00Z"))).toEqual(new Date("2027-02-28T09:00:00Z"));
  });

  it("ends the subscription now when closing for non-payment, and not at all if it paid meanwhile", async () => {
    const { workspace } = await given();
    await db.update(workspaces).set({ suspendedAt: new Date("2026-06-01T12:00:00Z"), suspendedFor: "payment" }).where(eq(workspaces.id, workspace.id));
    const { ended, storage, options } = fakes();
    expect(await closeWorkspace(db, workspace.id, { nonPayment: true }, options)).toBe(true);
    expect(ended).toEqual([{ subscriptionId: "sub_1", when: "now" }]);
    const other = await givenWorkspace(db, { slug: "paid" });
    expect(await closeWorkspace(db, other.id, { nonPayment: true }, options)).toBe(false);
    expect(await closedAt(other.id)).toBeNull();
    // Closed Workspaces' subscriptions are asked to end again each day.
    await closeAndDeleteDue(db, storage, options);
    expect(ended.at(-1)).toEqual({ subscriptionId: "sub_1", when: "period-end" });
  });

  it("suspends a reopened Workspace whose subscription ended, until it pays again", async () => {
    const { workspace, artist } = await given();
    await db.insert(sites).values({ artistId: artist.id, name: "Band", subdomain: "band" });
    const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, { script: "test" });
    const { options } = fakes();
    await closeWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Asked", understood: true }, options);
    await db.update(billingAccounts).set({ status: "canceled" }).where(eq(billingAccounts.workspaceId, workspace.id));
    await reopenWorkspaceAs(db, ll, { workspaceId: workspace.id, reason: "Back" }, options);
    expect((await db.select().from(workspaces).where(eq(workspaces.id, workspace.id)))[0]).toMatchObject({ closedAt: null, suspendedFor: "payment" });
  });

  it("deletes everything in a Workspace closed 90 days ago, media files too, keeping the Platform log", async () => {
    const { workspace, artist } = await given();
    await db.update(workspaces).set({ closedAt: new Date(now.getTime() - 90 * DAY) }).where(eq(workspaces.id, workspace.id));
    const other = await givenWorkspace(db, { slug: "recent" });
    await db.update(workspaces).set({ closedAt: new Date(now.getTime() - 89 * DAY) }).where(eq(workspaces.id, other.id));
    const { deleted, ended, storage, options } = fakes();
    expect(await closeAndDeleteDue(db, storage, options)).toMatchObject({ deleted: 1 });
    expect(deleted).toEqual([artist.id]);
    expect(ended.at(-1)).toEqual({ subscriptionId: "sub_1", when: "now" });
    expect(await db.select().from(workspaces).where(eq(workspaces.id, workspace.id))).toEqual([]);
    expect(await closedAt(other.id)).not.toBeNull();
    expect((await listPlatformLog(db, { workspaceId: workspace.id })).items.map((e) => e.kind)).toEqual(["workspace.deleted"]);
  });
});
