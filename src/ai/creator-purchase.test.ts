import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { handleBillingEvent } from "../billing/billing";
import { setSitePlan } from "../billing/plan";
import type { BillingGateway } from "../billing/gateway";
import { eq } from "drizzle-orm";
import { aiPurchases, designSessions, designSteps, type StepSource } from "../db/schema";
import type { Email } from "../email/mailer";
import {
  askOwnersToBuy,
  CREATOR_DAYS,
  CREATOR_STEP_CAP,
  CREATOR_STEPS_PER_HOUR,
  PRO_STEPS_PER_MONTH,
  proMonth,
  creatorFor,
  FREE_STEPS,
  grantCreator,
  grantFreeCreators,
  useFreeCreator,
  grantStepPack,
  packExpiry,
  requireCreatorBought,
  requireStepAllowed,
  startCreatorPurchase,
  startStepPackPurchase,
  STEP_PACK_MONTHS,
  STEP_PACK_STEPS,
  stepAllowance,
} from "./creator-purchase";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-14T12:00:00Z");
const DAY = 24 * 3600_000;

function fakeGateway() {
  const calls: string[] = [];
  let made = 0;
  const gateway: BillingGateway = {
    async endSubscription() {},
    async createCustomer({ workspaceId }) {
      calls.push(`customer ${workspaceId}`);
      return "cus_1";
    },
    async checkoutUrl() {
      throw new Error("not used");
    },
    async paymentUrl({ customerId, lookupKey, successUrl }) {
      made++;
      calls.push(`pay ${customerId} ${lookupKey} ${successUrl}`);
      return { checkoutId: `cs_${made}`, url: `https://checkout.stripe.test/c/${made}` };
    },
    async portalUrl() {
      throw new Error("not used");
    },
    async setSubscription() {
      throw new Error("not used");
    },
    parseEvent() {
      throw new Error("not used");
    },
  };
  return { gateway, calls };
}

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango", name: "Midnight Mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", name: "Olive Owner", isOwner: true });
  const secondOwner = await givenStaff(db, { workspaceId: workspace.id, email: "owner2@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test", name: "Dee Designer" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  return { workspace, owner, secondOwner, designer, editor, artist, site };
}

const urls = { successUrl: "https://admin.test/ok", cancelUrl: "https://admin.test/no" };

/** A session on the Site with steps made at these times (done unless said). */
async function givenSteps(siteId: string, times: Date[], status = "done") {
  const [session] = await db.insert(designSessions).values({ siteId, brief: "punk" }).returning();
  await db.insert(designSteps).values(times.map((createdAt, i) => ({ sessionId: session.id, number: i + 1, suggestion: "x", status, createdAt })));
  return session.id;
}

describe("paying for the AI site creator", () => {
  it("gives every built Site 20 free steps, used before the design sprint's, and pauses once they are gone", async () => {
    const { site } = await given();
    expect(FREE_STEPS).toBe(20);
    // A Site never built by the New Site wizard has none, even one built from a direction with the sprint.
    expect((await stepAllowance(db, site.id, now)).free).toBeNull();
    await db.insert(designSessions).values({ siteId: site.id, brief: "sprint", builtAt: now });
    expect((await stepAllowance(db, site.id, now)).free).toBeNull();
    const [session] = await db.insert(designSessions).values({ siteId: site.id, brief: "punk", builtAt: now, refinesSite: true }).returning();
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ free: { used: 0, cap: 20, left: 20 }, next: "free", paused: null });

    const at = (i: number) => new Date(now.getTime() - (i + 1) * 3 * 3600_000);
    await db.insert(designSteps).values(
      Array.from({ length: 21 }, (_, i) => ({ sessionId: session.id, number: i + 1, suggestion: "x", status: i === 0 ? "failed" : "done", allowance: "free" as StepSource, createdAt: at(i) })),
    );
    // A failed step gives its free one back: 20 used of 20.
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ free: { used: 20, cap: 20, left: 0 }, next: null, paused: "free-used-up" });
    await expect(db.transaction((tx) => requireStepAllowed(tx, site.id, now))).rejects.toMatchObject({ code: "free-steps-used-up" });

    // The sprint's steps come after, and don't count the free ones.
    await grantCreator(db, site.id, { now: new Date(now.getTime() - 4 * DAY) });
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ next: "creator", creator: { used: 0 } });
  });

  it("asks for the design sprint before a brief on the Design with AI screen", async () => {
    const { site } = await given();
    await expect(requireCreatorBought(db, site.id, now)).rejects.toMatchObject({ code: "creator-not-bought" });
    await grantCreator(db, site.id, { now });
    await requireCreatorBought(db, site.id, now);
  });

  it("sends an owner to Stripe to pay £149, and opens 30 days of steps once Stripe says it is paid", async () => {
    const { owner, site, workspace } = await given();
    const { gateway, calls } = fakeGateway();
    await expect(requireCreatorBought(db, site.id, now)).rejects.toMatchObject({ code: "creator-not-bought" });

    const url = await startCreatorPurchase(db, owner, site.id, gateway, urls, { now });
    expect(url).toBe("https://checkout.stripe.test/c/1");
    expect(calls).toEqual([`customer ${workspace.id}`, "pay cus_1 bandcms-ai-creator https://admin.test/ok"]);
    expect((await creatorFor(db, site.id, now)).waitingForPayment).toBe(true);
    // Not charged twice while Stripe confirms the first payment.
    await expect(startCreatorPurchase(db, owner, site.id, gateway, urls, { now })).rejects.toMatchObject({ code: "creator-payment-waiting" });
    expect(await db.select({ checkoutId: aiPurchases.checkoutId, status: aiPurchases.status }).from(aiPurchases)).toEqual([{ checkoutId: "cs_1", status: "pending" }]);
    await expect(requireCreatorBought(db, site.id, now)).rejects.toMatchObject({ code: "creator-not-bought" });

    await handleBillingEvent(db, { type: "payment-completed", checkoutId: "cs_1" }, { now });
    await handleBillingEvent(db, { type: "payment-completed", checkoutId: "cs_1" }, { now: new Date(now.getTime() + DAY) });
    const creator = await creatorFor(db, site.id, now);
    expect(creator.window).toEqual({ from: now, endsAt: new Date(now.getTime() + CREATOR_DAYS * DAY), free: false });
    expect(creator.waitingForPayment).toBe(false);
    await requireCreatorBought(db, site.id, now);
    // Bought for this Site, so it isn't sold again while its days last.
    await expect(startCreatorPurchase(db, owner, site.id, gateway, urls, { now })).rejects.toMatchObject({ code: "creator-already-bought" });

    const ended = new Date(now.getTime() + CREATOR_DAYS * DAY);
    await expect(requireCreatorBought(db, site.id, ended)).rejects.toMatchObject({ code: "creator-ended" });
    expect((await creatorFor(db, site.id, ended)).window).toBeNull();
  });

  it("takes payment from Workspace owners only", async () => {
    const { designer, site } = await given();
    const { gateway, calls } = fakeGateway();
    await expect(startCreatorPurchase(db, designer, site.id, gateway, urls)).rejects.toMatchObject({ code: "owner-only" });
    expect(calls).toEqual([]);
    expect(await db.select().from(aiPurchases)).toEqual([]);
  });

  it("emails every owner when a Designer asks them to pay, at most once an hour per Site", async () => {
    const { designer, editor, site } = await given();
    const sent: Email[] = [];
    const mailer = { send: async (email: Email) => void sent.push(email) };
    const ask = (at: Date, who = designer) => askOwnersToBuy(db, mailer, { ...who, name: who.name }, site.id, { buying: "creator", link: "https://admin.test/midnight-mango/sites/x/design", now: at });

    expect(await ask(now)).toBe(2);
    expect(sent.map((e) => e.to).sort()).toEqual(["owner2@x.test", "owner@x.test"]);
    expect(sent[0]).toMatchObject({ kind: "ai-creator-ask", buying: "creator", staffName: "Dee Designer", siteName: "Main", artistName: "The Undertones", workspaceName: "Midnight Mango", link: "https://admin.test/midnight-mango/sites/x/design" });
    await expect(ask(new Date(now.getTime() + 30 * 60_000))).rejects.toMatchObject({ code: "creator-asked-recently" });
    expect(await ask(new Date(now.getTime() + 61 * 60_000))).toBe(2);
    await expect(ask(now, editor)).rejects.toBeTruthy();

    await grantCreator(db, site.id, { now });
    await expect(ask(new Date(now.getTime() + 3 * 3600_000))).rejects.toMatchObject({ code: "creator-already-bought" });
    // Step packs can still be asked for, limited apart from the creator.
    const steps = (at: Date) => askOwnersToBuy(db, mailer, designer, site.id, { buying: "steps", link: "https://admin.test/x", now: at });
    expect(await steps(new Date(now.getTime() + 3 * 3600_000))).toBe(2);
    await expect(steps(new Date(now.getTime() + 3.5 * 3600_000))).rejects.toMatchObject({ code: "creator-asked-recently" });
    expect(sent.at(-1)).toMatchObject({ kind: "ai-creator-ask", buying: "steps" });
  });
});

describe("steps after the build", () => {
  it("counts the Site's steps in its 30 days towards 300, and pauses at the cap", async () => {
    const { site } = await given();
    expect([CREATOR_STEP_CAP, CREATOR_STEPS_PER_HOUR]).toEqual([300, 60]);
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ creator: null, pro: null, next: null, paused: "not-bought" });

    await grantCreator(db, site.id, { now });
    const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000);
    // Before the purchase and failed steps don't count; done, undone and working ones do, in any of the Site's sessions.
    await givenSteps(site.id, [hoursAgo(5)]);
    await givenSteps(site.id, [new Date(now.getTime() + 60_000)], "failed");
    await givenSteps(site.id, [new Date(now.getTime() + 60_000), new Date(now.getTime() + 120_000)]);
    const later = new Date(now.getTime() + 2 * 3600_000);
    expect(await stepAllowance(db, site.id, later)).toMatchObject({ creator: { used: 2, cap: 300, endsAt: new Date(now.getTime() + CREATOR_DAYS * DAY) }, next: "creator", paused: null });

    await givenSteps(site.id, Array.from({ length: 298 }, (_, i) => new Date(now.getTime() + 3 * 3600_000 + i * 6 * 60_000)));
    const atCap = new Date(now.getTime() + 2 * DAY);
    expect(await stepAllowance(db, site.id, atCap)).toMatchObject({ creator: { used: 300 }, next: null, paused: "used-up" });
    await expect(requireStepAllowed(db, site.id, atCap)).rejects.toMatchObject({ code: "design-steps-used-up" });

    const ended = new Date(now.getTime() + CREATOR_DAYS * DAY);
    expect(await stepAllowance(db, site.id, ended)).toMatchObject({ paused: "ended" });
    await expect(requireStepAllowed(db, site.id, ended)).rejects.toMatchObject({ code: "creator-ended" });
  });

  it("pauses for the rest of the hour after 60 steps in an hour", async () => {
    const { site } = await given();
    await grantCreator(db, site.id, { now });
    await givenSteps(site.id, Array.from({ length: 60 }, (_, i) => new Date(now.getTime() + i * 30_000)));
    const soon = new Date(now.getTime() + 40 * 60_000);
    const allowance = await stepAllowance(db, site.id, soon);
    expect(allowance).toMatchObject({ creator: { used: 60 }, hourUsed: 60, hourCap: 60, next: null, paused: "hourly", resumesAt: new Date(now.getTime() + 3600_000) });
    await expect(requireStepAllowed(db, site.id, soon)).rejects.toMatchObject({ code: "design-steps-hourly" });
    const afterAnHour = new Date(now.getTime() + 3600_000 + 1);
    expect(await stepAllowance(db, site.id, afterAnHour)).toMatchObject({ hourUsed: 59, paused: null });
  });
});

describe("the Pro Plan's steps (#216)", () => {
  /** Steps taken from the Pro Plan's month at these times. */
  async function givenProSteps(siteId: string, times: Date[]) {
    const [session] = await db.insert(designSessions).values({ siteId, brief: "x", refinesSite: true }).returning();
    await db.insert(designSteps).values(times.map((createdAt, i) => ({ sessionId: session.id, number: i + 1, suggestion: "x", status: "done", createdAt, allowance: "pro" as StepSource })));
  }

  it("gives a Pro Site 30 steps each UK month without the creator, not carried over, and stops when it leaves Pro", async () => {
    const { site, workspace } = await given();
    expect(PRO_STEPS_PER_MONTH).toBe(30);
    await setSitePlan(db, workspace.id, site.id, "pro", null);
    const december = new Date("2026-12-14T12:00:00Z");
    expect(await stepAllowance(db, site.id, december)).toMatchObject({ creator: null, pro: { used: 0, cap: 30, resetsAt: new Date("2027-01-01T00:00:00Z") }, next: "pro", paused: null });
    expect(await requireStepAllowed(db, site.id, december)).toEqual({ allowance: "pro", packId: null });

    await givenProSteps(site.id, Array.from({ length: 30 }, (_, i) => new Date(december.getTime() - 5 * DAY + i * 3 * 3600_000)));
    expect(await stepAllowance(db, site.id, december)).toMatchObject({ pro: { used: 30 }, next: null, paused: "pro-used-up" });
    await expect(requireStepAllowed(db, site.id, december)).rejects.toMatchObject({ code: "pro-steps-used-up" });
    // A new month starts again from 30, with nothing carried over.
    expect(await stepAllowance(db, site.id, new Date("2027-01-01T00:00:00Z"))).toMatchObject({ pro: { used: 0 }, next: "pro" });

    await setSitePlan(db, workspace.id, site.id, "plus", null);
    expect(await stepAllowance(db, site.id, new Date("2027-01-01T00:00:00Z"))).toMatchObject({ pro: null, next: null, paused: "not-bought" });
    // Nothing is deleted.
    expect(await db.select().from(designSteps)).toHaveLength(30);
  });

  it("starts the month at UK midnight, in summer time too", () => {
    expect(proMonth(new Date("2027-06-30T23:30:00Z"))).toEqual({ from: new Date("2027-06-30T23:00:00Z"), resetsAt: new Date("2027-07-31T23:00:00Z") });
  });

  it("uses the creator's days first, then the Pro steps", async () => {
    const { site, workspace } = await given();
    await setSitePlan(db, workspace.id, site.id, "pro", null);
    await grantCreator(db, site.id, { now });
    expect(await requireStepAllowed(db, site.id, now)).toEqual({ allowance: "creator", packId: null });
    await givenSteps(site.id, Array.from({ length: CREATOR_STEP_CAP }, (_, i) => new Date(now.getTime() + i * 60_000)));
    const later = new Date(now.getTime() + 2 * DAY);
    expect(await stepAllowance(db, site.id, later)).toMatchObject({ creator: { used: 300 }, pro: { used: 0 }, next: "pro", paused: null });
    expect(await requireStepAllowed(db, site.id, later)).toEqual({ allowance: "pro", packId: null });
  });
});

describe("step packs (#217)", () => {
  /** Steps taken from a pack at these times (done unless said). */
  async function givenPackSteps(siteId: string, packId: string, times: Date[], status = "done") {
    const [session] = await db.insert(designSessions).values({ siteId, brief: "x", refinesSite: true }).returning();
    await db.insert(designSteps).values(times.map((createdAt, i) => ({ sessionId: session.id, number: i + 1, suggestion: "x", status, createdAt, allowance: "pack" as StepSource, packId })));
  }

  it("sends an owner to Stripe for 25 steps on any Plan, counted once Stripe says it is paid", async () => {
    const { owner, designer, site, workspace } = await given();
    const { gateway, calls } = fakeGateway();
    expect(STEP_PACK_STEPS).toBe(25);
    await expect(startStepPackPurchase(db, designer, site.id, gateway, urls)).rejects.toMatchObject({ code: "owner-only" });

    expect(await startStepPackPurchase(db, owner, site.id, gateway, urls, { now })).toBe("https://checkout.stripe.test/c/1");
    expect(calls).toEqual([`customer ${workspace.id}`, "pay cus_1 bandcms-ai-steps-25 https://admin.test/ok"]);
    // Not counted, nor shown as the creator's payment, until Stripe says it is paid.
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ packs: null, paused: "not-bought" });
    expect((await creatorFor(db, site.id, now)).waitingForPayment).toBe(false);
    // A second pack may be bought.
    await startStepPackPurchase(db, owner, site.id, gateway, urls, { now });

    await handleBillingEvent(db, { type: "payment-completed", checkoutId: "cs_1" }, { now });
    const [pack] = await db.select().from(aiPurchases).where(eq(aiPurchases.checkoutId, "cs_1"));
    expect(await stepAllowance(db, site.id, now)).toMatchObject({ creator: null, pro: null, packs: { left: 25, expiresAt: packExpiry(now) }, next: "pack", paused: null });
    expect(await requireStepAllowed(db, site.id, now)).toEqual({ allowance: "pack", packId: pack.id });
  });

  it("uses packs after the creator's days and the Pro steps, the one expiring soonest first", async () => {
    const { site, workspace } = await given();
    await setSitePlan(db, workspace.id, site.id, "pro", null);
    await grantCreator(db, site.id, { now });
    await grantStepPack(db, site.id, { now: new Date(now.getTime() - 10 * DAY) });
    await grantStepPack(db, site.id, { now });
    const [older, newer] = await db.select({ id: aiPurchases.id }).from(aiPurchases).where(eq(aiPurchases.kind, "steps")).orderBy(aiPurchases.activeFrom);
    expect(await requireStepAllowed(db, site.id, now)).toMatchObject({ allowance: "creator" });

    await givenSteps(site.id, Array.from({ length: CREATOR_STEP_CAP }, (_, i) => new Date(now.getTime() + i * 60_000)));
    const later = new Date(now.getTime() + 2 * DAY);
    expect(await requireStepAllowed(db, site.id, later)).toMatchObject({ allowance: "pro" });
    const [session] = await db.insert(designSessions).values({ siteId: site.id, brief: "x", refinesSite: true }).returning();
    await db.insert(designSteps).values(Array.from({ length: PRO_STEPS_PER_MONTH }, (_, i) => ({ sessionId: session.id, number: i + 1, suggestion: "x", status: "done", createdAt: new Date(later.getTime() - 6 * 3600_000 + i * 60_000), allowance: "pro" as StepSource })));

    expect(await requireStepAllowed(db, site.id, later)).toEqual({ allowance: "pack", packId: older.id });
    // Failed steps give theirs back.
    await givenPackSteps(site.id, older.id, [new Date(later.getTime() - 3 * 3600_000)], "failed");
    await givenPackSteps(site.id, older.id, Array.from({ length: 24 }, (_, i) => new Date(later.getTime() - 2 * 3600_000 - i * 60_000)));
    expect(await stepAllowance(db, site.id, later)).toMatchObject({ packs: { left: 26, expiresAt: packExpiry(new Date(now.getTime() - 10 * DAY)) }, next: "pack" });
    await givenPackSteps(site.id, older.id, [new Date(later.getTime() - 2 * 3600_000 + 60_000)]);
    expect(await requireStepAllowed(db, site.id, later)).toEqual({ allowance: "pack", packId: newer.id });

    await givenPackSteps(site.id, newer.id, Array.from({ length: 25 }, (_, i) => new Date(later.getTime() - 90 * 60_000 - i * 60_000)));
    // On Pro, used-up Pro steps are what to wait for.
    expect(await stepAllowance(db, site.id, later)).toMatchObject({ packs: { left: 0, expiresAt: null }, next: null, paused: "pro-used-up" });
    await setSitePlan(db, workspace.id, site.id, "standard", null);
    expect(await stepAllowance(db, site.id, new Date(now.getTime() + CREATOR_DAYS * DAY))).toMatchObject({ creator: null, pro: null, paused: "packs-used-up" });
    await expect(requireStepAllowed(db, site.id, new Date(now.getTime() + CREATOR_DAYS * DAY))).rejects.toMatchObject({ code: "pack-steps-used-up" });
  });

  it("lets unused steps expire 12 months after the pack is paid for", async () => {
    const { site } = await given();
    expect(STEP_PACK_MONTHS).toBe(12);
    expect(packExpiry(new Date("2026-12-14T12:00:00Z"))).toEqual(new Date("2027-12-14T12:00:00Z"));
    await grantStepPack(db, site.id, { now });
    const lastMoment = new Date(packExpiry(now).getTime() - 1);
    expect(await stepAllowance(db, site.id, lastMoment)).toMatchObject({ packs: { left: 25 }, next: "pack" });
    expect(await stepAllowance(db, site.id, packExpiry(now))).toMatchObject({ packs: null, next: null, paused: "not-bought" });
  });
});

describe("free builds for the pilot (#219)", () => {
  it("lets an owner use the Workspace's given creator purchases on Sites of their choosing, one per Site", async () => {
    const { owner, designer, artist, site, workspace } = await given();
    const other = await createSite(db, workspace.id, artist.id, { name: "Second", subdomain: "second" });
    const third = await createSite(db, workspace.id, artist.id, { name: "Third", subdomain: "third" });
    expect((await creatorFor(db, site.id, now)).freeCreatorsLeft).toBe(0);
    expect(await useFreeCreator(db, owner, site.id, { now })).toBe(false);

    expect(await grantFreeCreators(db, workspace.id, 2)).toBe(2);
    expect((await creatorFor(db, site.id, now)).freeCreatorsLeft).toBe(2);
    await expect(useFreeCreator(db, designer, site.id, { now })).rejects.toMatchObject({ code: "owner-only" });
    expect(await useFreeCreator(db, owner, site.id, { now })).toBe(true);
    expect((await creatorFor(db, site.id, now)).window).toEqual({ from: now, endsAt: new Date(now.getTime() + CREATOR_DAYS * DAY), free: true });
    // Not used twice on the same Site.
    await expect(useFreeCreator(db, owner, site.id, { now })).rejects.toMatchObject({ code: "creator-already-bought" });
    await useFreeCreator(db, owner, other.id, { now });
    expect(await useFreeCreator(db, owner, third.id, { now })).toBe(false);
    expect((await creatorFor(db, third.id, now)).freeCreatorsLeft).toBe(0);
    // Not used while an owner's Stripe payment for the Site is on its way.
    await grantFreeCreators(db, workspace.id, 1);
    await startCreatorPurchase(db, owner, third.id, fakeGateway().gateway, urls, { now });
    await expect(useFreeCreator(db, owner, third.id, { now })).rejects.toMatchObject({ code: "creator-payment-waiting" });
    await expect(grantFreeCreators(db, workspace.id, 0)).rejects.toThrow();
  });
});
