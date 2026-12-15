import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { stepAllowance } from "../ai/creator-purchase";
import { aiPurchases, artists, designSessions, platformSettings, sites } from "../db/schema";
import type { Email } from "../email/mailer";
import { aiPausedForSession, aiPausedForSite, aiSpendFor, checkAiBudget, costsMoreThanItBrings, monthFromKey, monthOf, recordAiCall, setAiBudgetAs, setAiPausedAs } from "./ai-spend";
import { listOwnerPlatformLog, listPlatformLog } from "./platform-log";
import { addPlatformStaff } from "./platform-staff";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-15T12:00:00Z");
const TEST_ACTOR = { script: "test set-up" };

function recordingMailer() {
  const sent: Email[] = [];
  return { sent, mailer: { send: async (email: Email) => void sent.push(email) } };
}

/** Opus at $4/M input: 1M input tokens cost $4. */
const usage = (millionInput: number) => ({ model: "claude-opus-5-5", inputTokens: millionInput * 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

async function given() {
  await db.delete(platformSettings);
  const site = await givenSite(db, { subdomain: "undertones", name: "Main site" });
  const [artist] = await db.select().from(artists).where(eq(artists.id, site.artistId));
  const [session] = await db.insert(designSessions).values({ siteId: site.id, brief: "Punk" }).returning();
  const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
  const support = await addPlatformStaff(db, { email: "s@bandcms.test", name: "Sam", role: "support" }, TEST_ACTOR);
  return { site, workspaceId: artist.workspaceId, session, ll, support };
}

describe("AI spend (#277)", () => {
  it("keeps each model call's cost under its Site and Workspace, beside what they paid for AI", async () => {
    const g = await given();
    const { mailer } = recordingMailer();
    await recordAiCall(db, g.session.id, usage(10), { mailer, now }); // $40
    await recordAiCall(db, g.session.id, usage(5), { mailer, now: new Date("2026-11-30T23:00:00Z") }); // last month
    await db.insert(aiPurchases).values({ siteId: g.site.id, kind: "steps", status: "paid", activeFrom: now });
    await db.insert(aiPurchases).values({ siteId: g.site.id, kind: "creator", status: "free", activeFrom: now });
    const december = await aiSpendFor(db, monthOf(now));
    expect(december.totalMicroUsd).toBe(40_000_000);
    expect(december.workspaces).toEqual([
      expect.objectContaining({ workspaceId: g.workspaceId, spentMicroUsd: 40_000_000, incomePence: 1000, sites: [expect.objectContaining({ siteId: g.site.id, siteName: "Test Artist: Main site", calls: 1, incomePence: 1000 })] }),
    ]);
    // $40 ≈ £31.60, more than the £10 step pack.
    expect(costsMoreThanItBrings(december.workspaces[0])).toBe(true);
    expect((await aiSpendFor(db, monthFromKey("2026-11")!)).totalMicroUsd).toBe(20_000_000);

    // A Pro Site brings in its AI share every month.
    await db.update(sites).set({ plan: "pro" }).where(eq(sites.id, g.site.id));
    expect((await aiSpendFor(db, monthOf(now))).incomePence).toBe(1500);
    // ...but not in months before it was made.
    expect((await aiSpendFor(db, monthFromKey("2020-01")!)).incomePence).toBe(0);
    // A model the price list doesn't know is counted, at no cost.
    await recordAiCall(db, g.session.id, { ...usage(1), model: "some-new-model" }, { mailer, now });
    expect(await aiSpendFor(db, monthOf(now))).toMatchObject({ totalMicroUsd: 40_000_000, unpricedCalls: 1 });
  });

  it("emails Platform owners once at 80% of the budget and once at 100%, each month", async () => {
    const g = await given();
    await setAiBudgetAs(db, g.ll, { budget: "$100" });
    const { mailer, sent } = recordingMailer();
    await recordAiCall(db, g.session.id, usage(15), { mailer, now }); // $60
    expect(sent).toEqual([]);
    await recordAiCall(db, g.session.id, usage(5), { mailer, now }); // $80
    await recordAiCall(db, g.session.id, usage(1), { mailer, now }); // $84
    await recordAiCall(db, g.session.id, usage(5), { mailer, now }); // $104
    await recordAiCall(db, g.session.id, usage(5), { mailer, now }); // $124
    expect(sent.map((e) => e.kind === "ai-budget" && [e.to, e.percent, e.spent, e.budget, e.month])).toEqual([
      ["ll@bandcms.test", 80, "$80.00", "$100.00", "December 2026"],
      ["ll@bandcms.test", 100, "$104.00", "$100.00", "December 2026"],
    ]);
    // A new month starts again.
    const january = new Date("2027-01-02T12:00:00Z");
    await recordAiCall(db, g.session.id, usage(26), { mailer, now: january });
    expect(sent.at(-1)).toMatchObject({ percent: 100, month: "January 2027" });
    expect(await checkAiBudget(db, { mailer, now: january })).toBeNull();
  });

  it("takes a whole number of dollars as the budget, from Platform owners only, logged", async () => {
    const g = await given();
    for (const budget of ["abc", "1.5", "0", "-3"]) await expect(setAiBudgetAs(db, g.ll, { budget })).rejects.toMatchObject({ code: "ai-budget-invalid", field: "budget" });
    await expect(setAiBudgetAs(db, g.support, { budget: "100" })).rejects.toMatchObject({ code: "not-found" });
    await setAiBudgetAs(db, g.ll, { budget: "1,000" });
    await setAiBudgetAs(db, g.ll, { budget: "1000" }); // unchanged: not logged, and doesn't warn again
    await setAiBudgetAs(db, g.ll, { budget: "" });
    expect((await listPlatformLog(db, { kind: "ai.budget_set" }, { page: 1, size: 5 })).items.map((e) => e.summary)).toEqual(["Removed the monthly AI budget", "Set the monthly AI budget to $1,000.00"]);
  });

  it("pauses the creator for one Workspace or for everyone, refusing steps, with a reason the owners see", async () => {
    const g = await given();
    expect(await aiPausedForSite(db, g.site.id)).toBe(false);
    await expect(setAiPausedAs(db, g.ll, { workspaceId: g.workspaceId, paused: true, reason: "" })).rejects.toMatchObject({ code: "reason-missing" });
    await expect(setAiPausedAs(db, g.support, { workspaceId: g.workspaceId, paused: true, reason: "x" })).rejects.toMatchObject({ code: "not-found" });
    await setAiPausedAs(db, g.ll, { workspaceId: g.workspaceId, paused: true, reason: "Runaway spend" });
    expect(await aiPausedForSite(db, g.site.id)).toBe(true);
    expect(await stepAllowance(db, g.site.id, now)).toMatchObject({ paused: "platform", next: null });
    expect((await listOwnerPlatformLog(db, g.workspaceId)).items[0]).toMatchObject({ ownerSummary: "Band CMS paused the AI site creator for this Workspace", reason: "Runaway spend" });
    await setAiPausedAs(db, g.ll, { workspaceId: g.workspaceId, paused: false, reason: "Sorted" });
    expect(await aiPausedForSite(db, g.site.id)).toBe(false);

    await expect(setAiPausedAs(db, g.ll, { workspaceId: "nope", paused: true, reason: "x" })).rejects.toMatchObject({ code: "workspace-not-found" });
    await setAiPausedAs(db, g.ll, { paused: true, reason: "Model outage" });
    expect(await aiPausedForSite(db, g.site.id)).toBe(true);
    expect(await aiPausedForSession(db, g.session.id)).toBe(true);
    await setAiPausedAs(db, g.ll, { paused: false, reason: "Back" });
    expect(await aiPausedForSite(db, g.site.id)).toBe(false);
  });
});
