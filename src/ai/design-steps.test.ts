import { and, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setStaffRoles } from "../admin/staff";
import { componentRegistry } from "../components/registry";
import { aiPurchases, artistProfiles, designSessions, designSteps, newsPosts, pages, sites } from "../db/schema";
import { setLogSink } from "../observability/log";
import { publishPage, siteDrafts } from "../page-builder/page-builder";
import { loadPublishedPage } from "../sites/load-page";
import { resolveSitePath } from "../sites/resolve-path";
import { addThemeVersion, loadSiteTheme, publishTheme, themeForDesign } from "../themes/themes";
import { designDraftsToken } from "./design-preview";
import { buildFromDirection, startDesignSession, startRefiningSite } from "./design-sessions";
import { setSitePlan } from "../billing/plan";
import { answerProfileProposal, checkDesignAgain, checkStep, designStepsFor, FIX_ROUNDS, takeDesignStep, undoDesignSteps } from "./design-steps";
import type { A11yFailure, PageChecker, PageToCheck } from "./page-checks";
import { standInDesignModel } from "./stand-in-design-model";
import { CREATOR_STEP_CAP, FREE_STEPS, grantCreator, grantStepPack } from "./creator-purchase";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-14T12:00:00Z");

const logged: Record<string, unknown>[] = [];
beforeEach(() => {
  logged.length = 0;
  setLogSink((line) => logged.push(JSON.parse(line)));
});
afterEach(() => setLogSink(null));

/** A Site built from the punk direction, with a session ready to refine. */
async function givenBuiltSite() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  // The AI site creator is paid for on this Site (#215: src/ai/creator-purchase.test.ts covers paying).
  await grantCreator(db, site.id);
  const sessionId = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
  const { session, direction } = await firstDirection(sessionId);
  return { designer, editor, owner, site, sessionId: session, direction };
}

async function firstDirection(sessionId: string) {
  const { designDirections } = await import("../db/schema");
  const [direction] = await db.select().from(designDirections).where(and(eq(designDirections.sessionId, sessionId), eq(designDirections.number, 1)));
  return { session: sessionId, direction };
}

async function built() {
  const given = await givenBuiltSite();
  await buildFromDirection(db, given.designer, given.site.id, given.sessionId, given.direction.id, { replaceDrafts: true });
  return given;
}

/** A Component on the home Page's Draft with a text setting, and that setting's name. */
async function textSettingOnHome(siteId: string) {
  const home = (await siteDrafts(db, siteId)).find((p) => p.path === "/")!;
  for (const component of home.draft.components) {
    const field = componentRegistry.get(component.type)?.fields.find((f) => f.kind === "text");
    if (field) return { home, component, field: field.name };
  }
  throw new Error("No Component with a text setting on the home Page");
}

/** What a hand-made model answer used: nothing. */
const NO_USAGE = { model: "stand-in", inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

const theme = (siteId: string) => loadSiteTheme(db, siteId, { preview: true });
const stepsOf = (sessionId: string) => db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId)).orderBy(designSteps.number);

describe("refining a built Site in steps", () => {
  it("is for a session the Site was built from, by those who may design it", async () => {
    const { designer, editor, site, sessionId } = await givenBuiltSite();

    await expect(takeDesignStep(db, designer, site.id, sessionId, { suggestion: "darker", pictures: [] }, standInDesignModel())).rejects.toMatchObject({ code: "design-not-built" });
    await buildFromDirection(db, designer, site.id, sessionId, (await firstDirection(sessionId)).direction.id, { replaceDrafts: true });
    await expect(takeDesignStep(db, editor, site.id, sessionId, { suggestion: "darker", pictures: [] }, standInDesignModel())).rejects.toMatchObject({ code: expect.any(String) });
    await expect(designStepsFor(db, editor, site.id, sessionId)).rejects.toBeTruthy();
  });

  it("refines a Pro Site as it is with the Pro Plan's steps, without the creator (#216)", async () => {
    const workspace = await givenWorkspace(db, { slug: "pro-workspace" });
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@pro.test" });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Pro Band" });
    await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
    const site = await createSite(db, workspace.id, artist.id, { name: "Pro", subdomain: "pro-band" }, { wireframes: DEFAULT_WIREFRAMES });
    await expect(startRefiningSite(db, designer, site.id)).rejects.toMatchObject({ code: "refine-needs-steps" });

    await setSitePlan(db, workspace.id, site.id, "pro", null);
    const sessionId = await startRefiningSite(db, designer, site.id);
    // Asking again goes back to the same session.
    expect(await startRefiningSite(db, designer, site.id)).toBe(sessionId);
    const { number } = await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker header", pictures: [] }, standInDesignModel());
    expect(number).toBe(1);
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "done", allowance: "pro" }]);
    const { allowance } = await designStepsFor(db, designer, site.id, sessionId);
    expect(allowance).toMatchObject({ creator: null, pro: { used: 1, cap: 30 }, next: "pro" });
  });

  it("refines a Site on any Plan as it is with a step pack's steps, keeping which pack each came from (#217)", async () => {
    const workspace = await givenWorkspace(db, { slug: "pack-workspace" });
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@pack.test" });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Pack Band" });
    await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
    const site = await createSite(db, workspace.id, artist.id, { name: "Pack", subdomain: "pack-band" }, { wireframes: DEFAULT_WIREFRAMES });
    await grantStepPack(db, site.id);
    const [pack] = await db.select({ id: aiPurchases.id }).from(aiPurchases);

    const sessionId = await startRefiningSite(db, designer, site.id);
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker header", pictures: [] }, standInDesignModel());
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "done", allowance: "pack", packId: pack.id }]);
    expect((await designStepsFor(db, designer, site.id, sessionId)).allowance).toMatchObject({ packs: { left: 24 }, next: "pack" });
  });

  it("pauses steps at the creator's fair-use cap, once the free ones are used (#215, #297)", async () => {
    const { designer, site, sessionId } = await built();
    const [other] = await db.insert(designSessions).values({ siteId: site.id, brief: "old" }).returning();
    await db.insert(designSteps).values([
      ...Array.from({ length: FREE_STEPS }, (_, i) => ({ sessionId: other.id, number: i + 1, suggestion: "x", status: "done", allowance: "free" as const })),
      ...Array.from({ length: CREATOR_STEP_CAP }, (_, i) => ({ sessionId: other.id, number: FREE_STEPS + i + 1, suggestion: "x", status: "done" })),
    ]);
    await expect(takeDesignStep(db, designer, site.id, sessionId, { suggestion: "darker", pictures: [] }, standInDesignModel(), { now })).rejects.toMatchObject({ code: "design-steps-used-up" });
    expect(await stepsOf(sessionId)).toEqual([]);
  });

  it("puts the creator's CSS into a new unpublished Theme version and its setting changes into Drafts, leaving the live Site alone", async () => {
    const { designer, site, sessionId } = await built();
    const { component, field } = await textSettingOnHome(site.id);
    const liveBefore = await loadPublishedPage(db, site.id, "/");
    const [{ published }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));
    const css = `${(await theme(site.id)).customCss}\n.c-header { background: #111; color: #fff; }`;
    const model = standInDesignModel({
      steps: [{ reply: "Darkened the header and renamed it.", css, componentChanges: [{ path: "/", componentId: component.id, props: JSON.stringify({ [field]: "Loud and proud" }) }] }],
    });

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker header, louder words", pictures: [] }, model)).toEqual({ number: 1, ok: true });

    expect((await theme(site.id)).customCss).toBe(css);
    const home = (await siteDrafts(db, site.id)).find((p) => p.path === "/")!;
    expect(home.draft.components.find((c) => c.id === component.id)?.props[field]).toBe("Loud and proud");
    expect(await loadPublishedPage(db, site.id, "/")).toEqual(liveBefore);
    const [{ published: still }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));
    expect(still).toBe(published);
    const { steps, allowance } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps).toMatchObject([{ number: 1, suggestion: "Darker header, louder words", status: "done", reply: "Darkened the header and renamed it.", undone: false }]);
    // A built Site's free steps come first (#297).
    expect(allowance).toMatchObject({ free: { used: 1, cap: 20 }, creator: { used: 0, cap: 300 }, pro: null, next: "free", paused: null });
    expect(logged.map((l) => l.event)).toEqual(expect.arrayContaining(["design.step_started", "design.model_called", "design.step_taken"]));
  });

  it("reads the Site as it is now, so hand edits since the last step are sent and kept", async () => {
    const { designer, site, sessionId } = await built();
    const { home, component, field } = await textSettingOnHome(site.id);
    const handEdited = { ...home.draft, components: home.draft.components.map((c) => (c.id === component.id ? { ...c, props: { ...c.props, [field]: "By hand" } } : c)) };
    await db.update(pages).set({ draft: handEdited }).where(eq(pages.id, home.pageId));
    const model = standInDesignModel();

    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Warmer colours", pictures: [] }, model);

    const sent = model.requests.steps[0].site.pages.find((p) => p.path === "/")!;
    expect(sent.components.find((c) => c.id === component.id)?.props[field]).toBe("By hand");
    expect((await siteDrafts(db, site.id)).find((p) => p.path === "/")!.draft.components.find((c) => c.id === component.id)?.props[field]).toBe("By hand");
    expect(model.requests.steps[0]).toMatchObject({ brief: "punk", suggestion: "Warmer colours", earlier: [] });
  });

  it("keeps hand edits made while the creator thought: other settings are kept, and CSS edited meanwhile stops the step", async () => {
    const { designer, site, sessionId } = await built();
    const { home, component, field } = await textSettingOnHome(site.id);
    const other = home.draft.components.find((c) => c.id !== component.id)!;
    const css = `${(await theme(site.id)).customCss}\n.c-header { color: #000; }`;
    const answer = { reply: "Renamed", css, componentChanges: [{ path: "/", componentId: component.id, props: JSON.stringify({ [field]: "From the creator" }) }] };
    const handEditWhileThinking = async () => {
      const [row] = await db.select().from(pages).where(eq(pages.id, home.pageId));
      const draft = row.draft!;
      await db.update(pages).set({ draft: { ...draft, title: "Hand-titled", components: draft.components.map((c) => (c.id === other.id ? { ...c, props: { ...c.props, handEdited: true } } : c)) } }).where(eq(pages.id, home.pageId));
    };
    const model = { ...standInDesignModel(), refine: async () => (await handEditWhileThinking(), { ok: true as const, answer: { ...answer, css: (await theme(site.id)).customCss }, usage: NO_USAGE }) };

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Rename", pictures: [] }, model)).toEqual({ number: 1, ok: true });
    const after = (await siteDrafts(db, site.id)).find((p) => p.path === "/")!.draft;
    expect(after.title).toBe("Hand-titled");
    expect(after.components.find((c) => c.id === other.id)?.props.handEdited).toBe(true);
    expect(after.components.find((c) => c.id === component.id)?.props[field]).toBe("From the creator");

    const { addThemeVersion } = await import("../themes/themes");
    const cssEditWhileThinking = { ...standInDesignModel(), refine: async () => (await addThemeVersion(db, designer, site.id, { customCss: `${css}\n/* by hand */` }), { ok: true as const, answer, usage: NO_USAGE }) };
    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker", pictures: [] }, cssEditWhileThinking)).toEqual({ number: 2, ok: false });
    expect((await theme(site.id)).customCss).toBe(`${css}\n/* by hand */`);
    expect((await stepsOf(sessionId))[1]).toMatchObject({ status: "failed", failure: "changed" });
  });

  it("changes nothing when a step cut off as stuck finishes late", async () => {
    const { designer, site, sessionId } = await built();
    const cssBefore = (await theme(site.id)).customCss;
    const cutOffMeanwhile = {
      ...standInDesignModel(),
      refine: async () => {
        await db.update(designSteps).set({ status: "failed", failure: "failed" }).where(eq(designSteps.sessionId, sessionId));
        return { ok: true as const, answer: { reply: "Late", css: `${cssBefore}\n/* late */`, componentChanges: [] }, usage: NO_USAGE };
      },
    };

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Slow one", pictures: [] }, cutOffMeanwhile)).toEqual({ number: 1, ok: false });
    expect((await theme(site.id)).customCss).toBe(cssBefore);
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "failed", reply: null }]);
  });

  it("sends an unusable answer back once, and changes nothing when none comes back", async () => {
    const { designer, site, sessionId } = await built();
    const cssBefore = (await theme(site.id)).customCss;
    const draftsBefore = await siteDrafts(db, site.id);
    const bad = { reply: "x", css: "p { color: red", componentChanges: [] };
    const model = standInDesignModel({ steps: [bad, { reply: "x", css: cssBefore, componentChanges: [{ path: "/", componentId: "nope", props: "{}" }] }] });

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Bolder", pictures: [] }, model)).toEqual({ number: 1, ok: false });

    expect(model.requests.steps[1].retry?.problem).toMatch(/could not be read/);
    expect((await theme(site.id)).customCss).toBe(cssBefore);
    expect(await siteDrafts(db, site.id)).toEqual(draftsBefore);
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "failed", failure: "failed" }]);
    expect((await designStepsFor(db, designer, site.id, sessionId)).allowance.creator?.used).toBe(0);
  });

  it("undoes the last step, or goes back to any earlier point", async () => {
    const { designer, site, sessionId } = await built();
    const { component, field } = await textSettingOnHome(site.id);
    const cssBuilt = (await theme(site.id)).customCss;
    const draftsBuilt = await siteDrafts(db, site.id);
    const step = (n: number) => ({ reply: `Step ${n}`, css: `${cssBuilt}\n/* ${n} */`, componentChanges: [{ path: "/", componentId: component.id, props: JSON.stringify({ [field]: `Words ${n}` }) }] });
    const model = standInDesignModel({ steps: [step(1), step(2), step(3)] });
    for (const n of [1, 2, 3]) await takeDesignStep(db, designer, site.id, sessionId, { suggestion: `Change ${n}`, pictures: [] }, model);
    expect(model.requests.steps[2].earlier).toEqual([
      { suggestion: "Change 1", reply: "Step 1" },
      { suggestion: "Change 2", reply: "Step 2" },
    ]);

    expect(await undoDesignSteps(db, designer, site.id, sessionId, 2)).toBe(1);
    expect((await theme(site.id)).customCss).toBe(`${cssBuilt}\n/* 2 */`);

    expect(await undoDesignSteps(db, designer, site.id, sessionId, 0)).toBe(2);
    expect((await theme(site.id)).customCss).toBe(cssBuilt);
    expect(await siteDrafts(db, site.id)).toEqual(draftsBuilt);
    const { steps, allowance } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps.map((s) => s.undone)).toEqual([true, true, true]);
    expect(allowance.free?.used).toBe(3);
    expect(await undoDesignSteps(db, designer, site.id, sessionId, 0)).toBe(0);
  });

  it("works on one step at a time, and lets a step cut off long ago go", async () => {
    const { designer, site, sessionId } = await built();
    const [working] = await db.insert(designSteps).values({ sessionId, number: 1, suggestion: "first" }).returning();
    const soon = new Date(working.createdAt.getTime() + 60_000);
    const later = new Date(working.createdAt.getTime() + 16 * 60_000);

    await expect(takeDesignStep(db, designer, site.id, sessionId, { suggestion: "second", pictures: [] }, standInDesignModel(), { now: soon })).rejects.toMatchObject({ code: "design-step-working" });
    await expect(undoDesignSteps(db, designer, site.id, sessionId, 0, { now: soon })).rejects.toMatchObject({ code: "design-step-working" });

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "second", pictures: [] }, standInDesignModel(), { now: later })).toEqual({ number: 2, ok: true });
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "failed" }, { status: "done" }]);
  });

  it("asks for a suggestion and takes up to 3 pictures the model can read", async () => {
    const { designer, site, sessionId } = await built();
    const picture = (type: string, size = 10) => ({ name: "ref.png", type, size, bytes: async () => new Uint8Array(size) });
    const take = (suggestion: string, pictures: ReturnType<typeof picture>[]) => takeDesignStep(db, designer, site.id, sessionId, { suggestion, pictures }, standInDesignModel());

    await expect(take("  ", [])).rejects.toMatchObject({ code: "step-missing", field: "suggestion" });
    await expect(take("x".repeat(2001), [])).rejects.toMatchObject({ code: "step-too-long" });
    await expect(take("like this", [picture("image/png"), picture("image/png"), picture("image/png"), picture("image/png")])).rejects.toMatchObject({ code: "step-pictures-too-many" });
    await expect(take("like this", [picture("application/pdf")])).rejects.toMatchObject({ code: "step-picture-unsupported" });
    await expect(take("like this", [picture("image/png", 5 * 1024 * 1024 + 1)])).rejects.toMatchObject({ code: "step-picture-too-big" });
    await expect(takeDesignStep(db, designer, site.id, sessionId, { suggestion: "x", pictures: [] }, null)).rejects.toMatchObject({ code: "ai-not-set-up" });

    const model = standInDesignModel();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "like this", pictures: [picture("image/png")] }, model);
    expect(model.requests.steps[0].pictures).toEqual([{ name: "ref.png", mediaType: "image/png", base64: Buffer.from(new Uint8Array(10)).toString("base64") }]);
    expect((await stepsOf(sessionId))[0].fileNames).toEqual(["ref.png"]);
  });
});

describe("checking a step's answer", () => {
  it("lets the creator change only text, number, choice, link and tick-box settings of Components already there", async () => {
    const { site } = await built();
    const pagesNow = await siteDrafts(db, site.id);
    const { component, field } = await textSettingOnHome(site.id);
    const media = pagesNow.flatMap((p) => p.draft.components.map((c) => ({ page: p, c }))).find(({ c }) => componentRegistry.get(c.type)?.fields.some((f) => f.kind === "media"))!;
    const mediaField = componentRegistry.get(media.c.type)!.fields.find((f) => f.kind === "media")!.name;
    const answer = (changes: { path: string; componentId: string; props: string }[]) => ({ reply: "", css: "", componentChanges: changes });

    expect(checkStep(answer([{ path: "/", componentId: component.id, props: JSON.stringify({ [field]: "New" }) }]), pagesNow)).toMatchObject({ ok: true });
    expect(checkStep(answer([{ path: media.page.path, componentId: media.c.id, props: JSON.stringify({ [mediaField]: "someone-elses-photo" }) }]), pagesNow)).toMatchObject({ ok: false, problem: expect.stringContaining("no setting you may change") });
    expect(checkStep(answer([{ path: "/", componentId: component.id, props: "not json" }]), pagesNow)).toMatchObject({ ok: false, problem: expect.stringContaining("not JSON") });
    expect(checkStep(answer([{ path: "/nowhere", componentId: component.id, props: "{}" }]), pagesNow)).toMatchObject({ ok: false, problem: expect.stringContaining("no Component") });
  });
});

describe("the refining screen's live preview", () => {
  it("shows the Site's home Page and frame as their Drafts hold them, in the newest Theme version, by signed link", async () => {
    const { designer, site, sessionId } = await built();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Make it pop", pictures: [] }, standInDesignModel());
    const [row] = await db.select().from(sites).where(eq(sites.id, site.id));
    const token = designDraftsToken(sessionId, now);

    const resolved = await resolveSitePath(db, row, ["_design", token], now);

    expect(resolved).toMatchObject({ isPreview: true, served: { kind: "design-drafts", sessionId }, theme: { customCss: expect.stringContaining("Stand-in step 1: Make it pop") } });
    expect(await resolveSitePath(db, row, ["_design", designDraftsToken(sessionId, new Date(now.getTime() - 2 * 86_400_000))], now)).toEqual({ refused: "preview", reason: "expired" });
    expect(await resolveSitePath(db, row, ["_design", `${token}x`], now)).toEqual({ refused: "preview", reason: "unknown" });
  });

  it("shows any other Page's Draft at path/<its address>, for the accessibility check, but not the frame or a Detail layout", async () => {
    const { site, sessionId } = await built();
    const [row] = await db.select().from(sites).where(eq(sites.id, site.id));
    const token = designDraftsToken(sessionId, now);
    const drafts = await siteDrafts(db, site.id);
    const other = drafts.find((p) => p.path !== "/" && p.path !== "/_frame" && !p.path.includes("{"))!;
    const detail = drafts.find((p) => p.path.includes("{"));

    const resolved = await resolveSitePath(db, row, ["_design", token, "path", ...other.path.split("/").filter(Boolean)], now);

    expect(resolved).toMatchObject({ isPreview: true, basePath: `/_design/${token}/path${other.path}`, served: { kind: "design-drafts", sessionId } });
    expect("page" in resolved && resolved.page.title).toBe(other.title);
    expect(await resolveSitePath(db, row, ["_design", token, "path", "_frame"], now)).toEqual({ refused: "preview", reason: "unknown" });
    if (detail) expect(await resolveSitePath(db, row, ["_design", token, "path", ...detail.path.split("/").filter(Boolean)], now)).toEqual({ refused: "preview", reason: "unknown" });
    expect(await resolveSitePath(db, row, ["_design", token, "path", "nowhere"], now)).toEqual({ refused: "preview", reason: "unknown" });
  });
});

const SITE_ORIGIN = "http://undertones.bandcms.test:3000/";

/** A failure as the browser check would find it on a Page whose text is too faint. */
const faintText = (path: string): A11yFailure => ({
  path,
  view: "phone",
  rule: "color-contrast",
  impact: "serious",
  help: "Elements must meet minimum color contrast ratio thresholds",
  count: 3,
  example: ".c-header__name",
  detail: "Element has insufficient color contrast of 1.6 (foreground color: #c8c8c8, background color: #ffffff). Expected contrast ratio of 4.5:1",
});

/**
 * Stands for the browser check: every Page it is given fails contrast while
 * the Site's newest CSS has the stand-in's faint text, and `alsoFailing`
 * Pages fail whatever the CSS.
 */
function faintTextChecker(siteId: string, options: { alsoFailing?: string[]; cannotRun?: boolean } = {}) {
  const calls: PageToCheck[][] = [];
  const checker: PageChecker = {
    async check(pagesToCheck) {
      calls.push(pagesToCheck);
      if (options.cannotRun) return { ok: false, reason: "no-browser" };
      const faint = (await theme(siteId)).customCss.includes("#c8c8c8");
      return { ok: true, failures: pagesToCheck.filter((p) => faint || options.alsoFailing?.includes(p.path)).map((p) => faintText(p.path)) };
    },
  };
  return { checker, calls, run: { checker, siteOrigin: () => SITE_ORIGIN, now } };
}

const designCheckOf = async (siteId: string) => (await db.select({ check: sites.designCheck }).from(sites).where(eq(sites.id, siteId)))[0].check;

describe("checking each step for accessibility", () => {
  it("checks every Page in the drafts preview after a CSS change, and has the creator fix what fails before the step shows", async () => {
    const { designer, site, sessionId } = await built();
    const { run, calls } = faintTextChecker(site.id);
    const model = standInDesignModel();

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Low contrast greys please", pictures: [] }, model, { now, check: run })).toEqual({ number: 1, ok: true });

    const token = designDraftsToken(sessionId, now);
    const paths = (await siteDrafts(db, site.id)).map((p) => p.path).filter((p) => p !== "/_frame" && !p.includes("{"));
    expect(calls).toHaveLength(2);
    expect(calls[0].map((p) => p.path).sort()).toEqual(paths.sort());
    expect(calls[0][0]).toEqual({ path: "/", url: `http://undertones.bandcms.test:3000/_design/${token}` });
    expect(calls[0].find((p) => p.path !== "/")!.url).toMatch(new RegExp(`^http://undertones\\.bandcms\\.test:3000/_design/${token}/path/`));
    expect(model.requests.steps).toHaveLength(2);
    expect(model.requests.steps[1].retry?.problem).toContain("color-contrast");
    expect(model.requests.steps[1].retry?.problem).toContain("Expected contrast ratio of 4.5:1");
    expect((await theme(site.id)).customCss).not.toContain("#c8c8c8");
    expect(await designCheckOf(site.id)).toEqual({ state: "passed", checkedAt: now.toISOString(), css: expect.any(String), failures: [] });
    expect(await stepsOf(sessionId)).toMatchObject([{ status: "done", failure: null }]);
    expect(logged.map((l) => l.event)).toEqual(expect.arrayContaining(["design.step_fixing", "design.checked", "design.step_taken"]));

    // Undone back to how it was built, the whole step goes, the first answer and its fix alike.
    await undoDesignSteps(db, designer, site.id, sessionId, 0, { now, check: run });
    expect((await theme(site.id)).customCss).not.toContain("Stand-in step 1");
  });

  it("keeps what the creator couldn't fix, and won't publish the Theme or a failing Page until a check passes", async () => {
    const { designer, site, sessionId } = await built();
    const { run } = faintTextChecker(site.id);
    const model = standInDesignModel();

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Stubborn low contrast", pictures: [] }, model, { now, check: run })).toEqual({ number: 1, ok: true });

    expect(model.requests.steps).toHaveLength(1 + FIX_ROUNDS);
    const check = await designCheckOf(site.id);
    expect(check).toMatchObject({ state: "failed", failures: expect.arrayContaining([faintText("/")]) });
    const { versions } = await themeForDesign(db, designer, site.id);
    await expect(publishTheme(db, designer, site.id, String(versions[0].number))).rejects.toMatchObject({ code: "design-check-failing", detail: expect.stringContaining("Home page (/), at phone width: text doesn't stand out enough") });
    const home = (await siteDrafts(db, site.id)).find((p) => p.path === "/")!;
    await expect(publishPage(db, designer, home.pageId)).rejects.toMatchObject({ code: "design-check-failing" });

    // Fixed by hand, then checked again: it can go live.
    const fixed = (await theme(site.id)).customCss.replace(/body, body \* \{[^}]*\}/g, "");
    await addThemeVersion(db, designer, site.id, { customCss: fixed });
    expect(await checkDesignAgain(db, designer, site.id, sessionId, run)).toMatchObject({ state: "passed" });
    const after = await themeForDesign(db, designer, site.id);
    await publishTheme(db, designer, site.id, String(after.versions[0].number));
    await publishPage(db, designer, home.pageId);
  });

  it("checks again only the Pages a step changed when it changes no CSS, keeping what was found on the rest", async () => {
    const { designer, site, sessionId } = await built();
    const other = (await siteDrafts(db, site.id)).find((p) => p.path !== "/" && p.path !== "/_frame" && !p.path.includes("{"))!.path;
    const { run, calls } = faintTextChecker(site.id, { alsoFailing: [other] });
    expect(await checkDesignAgain(db, designer, site.id, sessionId, run)).toMatchObject({ state: "failed", failures: [faintText(other)] });
    const { component, field } = await textSettingOnHome(site.id);
    const model = standInDesignModel({ steps: [{ reply: "Renamed.", css: (await theme(site.id)).customCss, componentChanges: [{ path: "/", componentId: component.id, props: JSON.stringify({ [field]: "New words" }) }] }] });

    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "New words", pictures: [] }, model, { now, check: run });

    expect(calls.at(-1)!.map((p) => p.path)).toEqual(["/"]);
    expect(await designCheckOf(site.id)).toMatchObject({ state: "failed", failures: [faintText(other)] });
    // A Page with nothing found on it can still be published; the failing one can't.
    const drafts = await siteDrafts(db, site.id);
    await publishPage(db, designer, drafts.find((p) => p.path === "/")!.pageId);
    await expect(publishPage(db, designer, drafts.find((p) => p.path === other)!.pageId)).rejects.toMatchObject({ code: "design-check-failing" });
  });

  it("won't publish a design whose check couldn't run, and checks the Site once it is built", async () => {
    const given = await givenBuiltSite();
    const { run } = faintTextChecker(given.site.id, { cannotRun: true });
    await buildFromDirection(db, given.designer, given.site.id, given.sessionId, given.direction.id, { replaceDrafts: true, check: run });

    expect(await designCheckOf(given.site.id)).toMatchObject({ state: "unchecked" });
    const { versions } = await themeForDesign(db, given.designer, given.site.id);
    await expect(publishTheme(db, given.designer, given.site.id, String(versions[0].number))).rejects.toMatchObject({ code: "design-check-not-run" });
    expect(logged.map((l) => l.event)).toContain("design.check_failed");
  });

  it("wants a new check once the CSS changes after one passed, such as by hand", async () => {
    const { designer, site, sessionId } = await built();
    const { run } = faintTextChecker(site.id);
    await checkDesignAgain(db, designer, site.id, sessionId, run);
    await addThemeVersion(db, designer, site.id, { customCss: `${(await theme(site.id)).customCss}\n.c-header { color: #777; }` });

    const { versions } = await themeForDesign(db, designer, site.id);
    await expect(publishTheme(db, designer, site.id, String(versions[0].number))).rejects.toMatchObject({ code: "design-check-not-run" });
    await checkDesignAgain(db, designer, site.id, sessionId, run);
    await publishTheme(db, designer, site.id, String(versions[0].number));
  });

  it("keeps the newest check when checks overlap, won't check while a step works, and counts a broken check as not run", async () => {
    const { designer, site, sessionId } = await built();
    const { run } = faintTextChecker(site.id, { alsoFailing: ["/"] });
    await checkDesignAgain(db, designer, site.id, sessionId, run);
    const { run: older } = faintTextChecker(site.id);
    await checkDesignAgain(db, designer, site.id, sessionId, { ...older, now: new Date(now.getTime() - 60_000) });
    expect(await designCheckOf(site.id)).toMatchObject({ state: "failed" });

    const broken: PageChecker = { check: async () => Promise.reject(new Error("axe broke")) };
    expect(await checkDesignAgain(db, designer, site.id, sessionId, { checker: broken, siteOrigin: () => SITE_ORIGIN, now: new Date(now.getTime() + 60_000) })).toMatchObject({ state: "unchecked" });

    await db.insert(designSteps).values({ sessionId, number: 1, suggestion: "working" });
    await expect(checkDesignAgain(db, designer, site.id, sessionId, run)).rejects.toMatchObject({ code: "design-step-working" });
  });
});

describe("the creator's words", () => {
  it("never starts News posts for a Designer, who can't add Content: the preview's sample content stands in", async () => {
    const { designer, site, sessionId } = await built();
    const model = standInDesignModel();
    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Write a news post about the new look", pictures: [] }, model)).toEqual({ number: 1, ok: true });
    expect(model.requests.steps[0].mayWriteNews).toBe(false);
    expect(await db.select().from(newsPosts).where(eq(newsPosts.artistId, site.artistId))).toEqual([]);
    expect((await designStepsFor(db, designer, site.id, sessionId)).steps[0].newsPosts).toEqual([]);
  });

  it("starts News posts it writes for an owner as Drafts marked as made by AI, and never changes existing ones", async () => {
    const { owner: designer, site, sessionId } = await built();
    const [existing] = await db.insert(newsPosts).values({ artistId: site.artistId, slug: "tour-dates", title: "Tour dates", draft: null, publishedAt: now }).returning();
    const model = standInDesignModel();

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Write a news post about the new look", pictures: [] }, model)).toEqual({ number: 1, ok: true });

    expect(model.requests.steps[0].mayWriteNews).toBe(true);
    expect(model.requests.steps[0].site.artist?.newsTitles).toEqual(["Tour dates"]);
    const posts = await db.select().from(newsPosts).where(eq(newsPosts.artistId, site.artistId));
    const made = posts.find((p) => p.id !== existing.id)!;
    expect(made).toMatchObject({ madeByAi: true, publishedAt: null, draft: { title: expect.stringContaining("Stand-in news"), body: expect.any(Array) } });
    expect(posts.find((p) => p.id === existing.id)).toEqual(existing);
    const { steps } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps[0].newsPosts).toEqual([{ id: made.id, title: made.draft!.title }]);
  });

  it("sends News posts it can't use back once, such as too many", async () => {
    const { owner: designer, site, sessionId } = await built();
    const css = (await theme(site.id)).customCss;
    const post = { title: "A post", summary: "", body: "Words." };
    const model = standInDesignModel({ steps: [{ reply: "Wrote four.", css, componentChanges: [], newsDrafts: [post, post, post, post] }, { reply: "Wrote one.", css, componentChanges: [], newsDrafts: [post] }] });

    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "News please", pictures: [] }, model)).toEqual({ number: 1, ok: true });

    expect(model.requests.steps[1].retry?.problem).toContain("at most 3 News posts");
    expect(await db.select({ slug: newsPosts.slug }).from(newsPosts).where(eq(newsPosts.artistId, site.artistId))).toEqual([{ slug: "a-post" }]);
  });

  it("proposes profile text that changes nothing until someone who may edit the profile accepts it", async () => {
    const given = await built();
    const { designer, owner, site, sessionId } = given;
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "A punchier bio", pictures: [] }, standInDesignModel());
    const profile = async () => (await db.select({ shortBio: artistProfiles.shortBio }).from(artistProfiles).where(eq(artistProfiles.artistId, site.artistId)))[0]?.shortBio ?? "";
    expect(await profile()).toBe("");
    const { steps } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps[0].profileProposal).toMatchObject({ shortBio: "Stand-in bio: A punchier bio", answer: null });

    // A Designer may not change the live profile, so can't accept it.
    await expect(answerProfileProposal(db, designer, site.id, sessionId, 1, true)).rejects.toMatchObject({ code: "not-permitted" });
    await answerProfileProposal(db, owner, site.id, sessionId, 1, true);
    expect(await profile()).toBe("Stand-in bio: A punchier bio");
    await expect(answerProfileProposal(db, designer, site.id, sessionId, 1, false)).rejects.toMatchObject({ code: "profile-proposal-answered" });

    // Declined: nothing changes.
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Another bio", pictures: [] }, standInDesignModel());
    await answerProfileProposal(db, designer, site.id, sessionId, 2, false);
    expect(await profile()).toBe("Stand-in bio: A punchier bio");
    expect((await designStepsFor(db, designer, site.id, sessionId)).steps[1].profileProposal).toMatchObject({ answer: "declined", answeredBy: designer.id });
  });
});
