import type { WireframeChoice } from "../wireframes/wireframes";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite, setContributorSettings } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setStaffRoles } from "../admin/staff";
import { WorkspaceError } from "../admin/workspace-error";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { designDirections, designSessions, pages, sites } from "../db/schema";
import { loggablePath, setLogSink } from "../observability/log";
import { loadPublishedPage } from "../sites/load-page";
import { resolveSitePath } from "../sites/resolve-path";
import { BASE_TEMPLATES, findBaseTemplate } from "../templates/base-templates";
import { loadSiteTheme } from "../themes/themes";
import { designPreviewToken, loadDesignPreview } from "./design-preview";
import { buildFromDirection, designSessionsFor, draftsReplacedByBuilding, mixDirections, startDesignSession } from "./design-sessions";
import { RECORDED_DIRECTIONS } from "./recorded-designs";
import { standInDesignModel } from "./stand-in-design-model";
import { grantCreator } from "./creator-purchase";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-14T12:00:00Z");

async function givenSite(options: { wireframes?: WireframeChoice } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const contributor = await givenStaff(db, { workspaceId: workspace.id, email: "band@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: false });
  await setStaffRoles(db, workspace.id, contributor.id, { [artist.id]: "contributor" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: options.wireframes })), artistId: artist.id };
  // The AI site creator is paid for on this Site (#215: src/ai/creator-purchase.test.ts covers paying).
  await grantCreator(db, site.id);
  const other = { ...(await createSite(db, workspace.id, artist.id, { name: "Tour", subdomain: "undertones-tour" })), artistId: artist.id };
  return { owner, designer, editor, contributor, site, other };
}

const [punk, folk, stage] = RECORDED_DIRECTIONS.map((r) => r.design);

async function directionsOf(sessionId: string) {
  return db.select().from(designDirections).where(eq(designDirections.sessionId, sessionId)).orderBy(designDirections.number);
}

async function sessionRow(id: string) {
  const [row] = await db.select().from(designSessions).where(eq(designSessions.id, id));
  return row;
}

const logged: Record<string, unknown>[] = [];
beforeEach(() => {
  logged.length = 0;
  setLogSink((line) => logged.push(JSON.parse(line)));
});
afterEach(() => setLogSink(null));

/** A build's counts, failing the test if it stopped to ask about unpublished changes. */
function builtCounts(result: Awaited<ReturnType<typeof buildFromDirection>>) {
  if ("draftsInTheWay" in result) throw new Error(`Build stopped for Drafts on: ${result.draftsInTheWay.join(", ")}`);
  return result;
}

describe("three Design directions from a text brief", () => {
  it("stores the brief and the three directions the model offered, without changing the Site", async () => {
    const { designer, site } = await givenSite();

    const id = await startDesignSession(db, designer, site.id, { brief: "  Folk, warm and wooden.  " }, standInDesignModel());

    expect(await sessionRow(id)).toMatchObject({ siteId: site.id, createdBy: designer.id, brief: "Folk, warm and wooden.", failure: null, builtDirectionId: null });
    // The recording the brief names comes first.
    expect(await directionsOf(id)).toMatchObject([
      { number: 1, templateId: "release-spotlight", css: folk.css, summary: folk.summary, mixRequest: null },
      { number: 2, templateId: "photo-hero", css: punk.css },
      { number: 3, templateId: "dark-stage", css: stage.css },
    ]);
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual(await loadSiteTheme(db, site.id));
    const { sessions } = await designSessionsFor(db, designer, site.id);
    expect(sessions).toMatchObject([{ id, failure: null, mixesLeft: 3, directions: [{ number: 1, templateName: "Release spotlight" }, { number: 2 }, { number: 3 }] }]);
  });

  it("asks the model with the brief, the Base templates, the published class names and the library fonts", async () => {
    const { owner, site } = await givenSite();
    const model = standInDesignModel();

    await startDesignSession(db, owner, site.id, { brief: "Folk, warm and wooden." }, model);

    const [request] = model.requests.directions;
    expect(request).toMatchObject({ artistName: "The Undertones", siteName: "Main", brief: "Folk, warm and wooden." });
    expect(request.templates.map((t) => t.id)).toEqual(BASE_TEMPLATES.map((t) => t.id));
    expect(request.classNames).toContain(".c-header: ");
    expect(request.classNames).toContain('[data-page="/tour-dates/reviews"]');
    expect(request.fonts).toContain("Abril Fatface");
    expect(request.fonts).not.toContain("Arial (on every device)");
  });

  it("logs each model call's tokens, model and cost estimate under the Design session", async () => {
    const { designer, site } = await givenSite();

    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());

    expect(logged.filter((l) => l.event === "design.model_called")).toEqual([
      expect.objectContaining({ designSessionId: id, model: "stand-in", outcome: "answered", usedInput: 4, costEstimateUsd: 0 }),
    ]);
  });

  it("sends an answer with an unusable direction back once with what was wrong", async () => {
    const { designer, site } = await givenSite();
    const bad = { ...punk, css: "@import 'https://evil.example/x.css';" };
    const model = standInDesignModel({ directions: [[folk, bad, stage], [folk, punk, stage]] });

    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, model);

    expect(model.requests.directions).toHaveLength(2);
    expect(model.requests.directions[1].retry?.problem).toMatch(/^Direction 2: .*@import/);
    expect((await directionsOf(id)).map((d) => d.css)).toEqual([folk.css, punk.css, stage.css]);
  });

  it("keeps the usable directions when the second answer is no better, and asks for exactly three", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel({ directions: [[folk, { ...punk, templateId: "glitter" }]] });

    const id = await startDesignSession(db, designer, site.id, { brief: "x" }, model);

    expect(model.requests.directions[1].retry?.problem).toMatch(/^Give exactly 3 directions, not 2\. Direction 2: "glitter" is not a Base template id/);
    expect((await directionsOf(id)).map((d) => d.templateId)).toEqual(["release-spotlight"]);
  });

  it("gives up when nothing usable comes back, the model declines or fails", async () => {
    const { designer, site } = await givenSite();

    const unusable = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel({ directions: [[{ ...punk, templateId: "glitter" }]] }));
    const refused = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel({ directions: [{ refused: true }] }));
    const failed = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel({ directions: [{ failed: true }] }));

    expect(await sessionRow(unusable)).toMatchObject({ failure: "failed" });
    expect(await sessionRow(refused)).toMatchObject({ failure: "refused" });
    expect(await sessionRow(failed)).toMatchObject({ failure: "failed" });
    expect(await db.select().from(designDirections)).toEqual([]);
  });

  it("marks the session failed when asking the model throws", async () => {
    const { designer, site } = await givenSite();
    const broken = { name: "broken", directions: async () => Promise.reject(new Error("boom")), mix: async () => Promise.reject(new Error("boom")), refine: async () => Promise.reject(new Error("boom")), questions: async () => Promise.reject(new Error("boom")), wizardDirections: async () => Promise.reject(new Error("boom")), wizardMix: async () => Promise.reject(new Error("boom")) };

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, broken)).rejects.toThrow("boom");
    expect((await designSessionsFor(db, designer, site.id)).sessions).toMatchObject([{ directions: [], failure: "failed" }]);
  });

  it("says AI is not set up, and asks for a brief, before sending anything", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel();

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, null)).rejects.toMatchObject({ code: "ai-not-set-up" });
    await expect(startDesignSession(db, designer, site.id, { brief: "   " }, model)).rejects.toMatchObject({ code: "brief-missing", field: "brief" });
    await expect(startDesignSession(db, designer, site.id, { brief: "x".repeat(4001) }, model)).rejects.toMatchObject({ code: "brief-too-long" });
    expect(model.requests.directions).toEqual([]);
    expect(await db.select().from(designSessions)).toEqual([]);
  });

  it("caps a Site at 5 briefs a day", async () => {
    const { designer, site, other } = await givenSite();
    for (let i = 0; i < 5; i++) await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel())).rejects.toMatchObject({ code: "design-briefs-used-up" });
    await db.update(designSessions).set({ createdAt: new Date(Date.now() - 25 * 3600_000) });
    await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    expect(await designSessionsFor(db, designer, other.id)).toMatchObject({ sessions: [] });
  });

  it("is only for owners and the Artist's Designers", async () => {
    const { designer, editor, contributor, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const [direction] = await directionsOf(id);
    const outsiderWorkspace = await givenWorkspace(db, { slug: "other" });
    const outsider = await givenStaff(db, { workspaceId: outsiderWorkspace.id, email: "o@y.test", isOwner: true });

    for (const actor of [editor, contributor, outsider]) {
      await expect(startDesignSession(db, actor, site.id, { brief: "punk" }, standInDesignModel())).rejects.toBeInstanceOf(WorkspaceError);
      await expect(designSessionsFor(db, actor, site.id)).rejects.toBeInstanceOf(WorkspaceError);
      await expect(mixDirections(db, actor, site.id, id, { instruction: "1 and 2" }, standInDesignModel())).rejects.toBeInstanceOf(WorkspaceError);
      await expect(buildFromDirection(db, actor, site.id, id, direction.id, { replaceDrafts: true })).rejects.toBeInstanceOf(WorkspaceError);
    }
  });
});

describe("mixing directions", () => {
  it("adds the mix the model made as a new direction, from the directions offered and what was asked", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const mixed = { ...stage, css: `${stage.css}\n.c-header { font-family: "Anton", sans-serif; }`, summary: "Stage colours, punk type." };
    const model = standInDesignModel({ mixes: [mixed] });

    expect(await mixDirections(db, designer, site.id, id, { instruction: "  the fonts of 1 with the colours of 3 " }, model)).toBe(4);

    expect(model.requests.mixes[0]).toMatchObject({ brief: "punk", instruction: "the fonts of 1 with the colours of 3", offered: [{ number: 1, css: punk.css }, { number: 2 }, { number: 3 }] });
    expect((await directionsOf(id))[3]).toMatchObject({ number: 4, templateId: "dark-stage", css: mixed.css, summary: mixed.summary, mixRequest: "the fonts of 1 with the colours of 3" });
  });

  it("sends an unusable mix back once, and adds nothing when none comes back", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const retried = standInDesignModel({ mixes: [{ ...punk, css: "p { color: red" }, punk] });

    expect(await mixDirections(db, designer, site.id, id, { instruction: "2 please" }, retried)).toBe(4);
    expect(retried.requests.mixes[1].retry?.problem).toMatch(/could not be read/);
    expect(await mixDirections(db, designer, site.id, id, { instruction: "2 please" }, standInDesignModel({ mixes: [{ refused: true }] }))).toBeNull();
    expect(await directionsOf(id)).toHaveLength(4);
  });

  it("adds nothing when the model call throws", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const broken = { ...standInDesignModel(), mix: async () => Promise.reject(new Error("connection reset")) };

    expect(await mixDirections(db, designer, site.id, id, { instruction: "1 and 2" }, broken)).toBeNull();
    expect(await directionsOf(id)).toHaveLength(3);
  });

  it("asks what to mix, and allows 3 mixes a brief", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());

    await expect(mixDirections(db, designer, site.id, id, { instruction: " " }, standInDesignModel())).rejects.toMatchObject({ code: "mix-missing", field: "instruction" });
    await expect(mixDirections(db, designer, site.id, id, { instruction: "1" }, null)).rejects.toMatchObject({ code: "ai-not-set-up" });
    for (let i = 0; i < 3; i++) await mixDirections(db, designer, site.id, id, { instruction: "1 and 2" }, standInDesignModel());
    await expect(mixDirections(db, designer, site.id, id, { instruction: "1 and 2" }, standInDesignModel())).rejects.toMatchObject({ code: "mixes-used-up" });
    expect((await designSessionsFor(db, designer, site.id)).sessions[0].mixesLeft).toBe(0);
  });
});

describe("building the Site from a direction", () => {
  it("puts every Page of the direction's template into Drafts and its look into an unpublished Theme version", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const [direction] = await directionsOf(id);
    const template = findBaseTemplate("photo-hero")!;
    const liveHomeBefore = await loadPublishedPage(db, site.id, "/");
    const liveThemeBefore = await loadSiteTheme(db, site.id);

    const built = builtCounts(await buildFromDirection(db, designer, site.id, id, direction.id, { replaceDrafts: false }));

    const rows = await db.select().from(pages).where(eq(pages.siteId, site.id));
    // The blank Site's home Page gets a Draft; every other template Page, the frame and the Detail layouts are made unpublished.
    expect(built).toMatchObject({ changed: 1, made: template.pages.length - 1 + 1 + Object.keys(template.detailLayouts).length, skipped: 0 });
    expect(rows.filter((r) => r.publishedAt === null)).toHaveLength(built.made);
    const home = rows.find((r) => r.path === "/")!;
    expect(home.draft?.title).toBe(home.title);
    expect(home.draft?.components.map((c) => c.type)).toContain("artist-hero");
    expect(rows.find((r) => r.isFrame)?.draft?.components.map((c) => c.type)).toEqual(expect.arrayContaining(["header", "page-content", "footer"]));
    expect(rows.find((r) => r.detailOf === "news")?.draft?.path).toBe("/news/{slug}");
    // Nothing live changed.
    expect(await loadPublishedPage(db, site.id, "/")).toEqual(liveHomeBefore);
    expect(await loadSiteTheme(db, site.id)).toEqual(liveThemeBefore);
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: template.theme.tokens, customCss: `${template.theme.customCss}\n\n${punk.css}` });
    expect(await sessionRow(id)).toMatchObject({ builtDirectionId: direction.id });
  });

  it("on a Site with live Pages, gives them Drafts and never deletes or publishes them", async () => {
    const { designer, site } = await givenSite({ wireframes: DEFAULT_WIREFRAMES });
    const id = await startDesignSession(db, designer, site.id, { brief: "folk" }, standInDesignModel());
    const [folkDirection] = await directionsOf(id);
    const before = await db.select().from(pages).where(eq(pages.siteId, site.id));
    const [{ published }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));

    const built = builtCounts(await buildFromDirection(db, designer, site.id, id, folkDirection.id, { replaceDrafts: false }));

    const after = await db.select().from(pages).where(eq(pages.siteId, site.id));
    expect(after.length).toBe(before.length + built.made);
    for (const page of before) {
      const kept = after.find((p) => p.id === page.id)!;
      expect(kept).toMatchObject({ path: page.path, title: page.title, publishedAt: page.publishedAt });
    }
    expect(built.changed).toBeGreaterThan(0);
    const [{ published: stillPublished }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));
    expect(stillPublished).toBe(published);
  });

  it("asks before replacing unpublished changes on a Page, and replaces them only when told to", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const [first, second] = await directionsOf(id);
    builtCounts(await buildFromDirection(db, designer, site.id, id, first.id, { replaceDrafts: false }));
    const afterFirst = await db.select().from(pages).where(eq(pages.siteId, site.id));
    const themeAfterFirst = await loadSiteTheme(db, site.id, { preview: true });

    const asked = await buildFromDirection(db, designer, site.id, id, second.id, { replaceDrafts: false });

    expect(asked).toMatchObject({ draftsInTheWay: expect.arrayContaining(["Site frame"]) });
    expect(await draftsReplacedByBuilding(db, designer, site.id, id, second.id)).toEqual("draftsInTheWay" in asked ? asked.draftsInTheWay : []);
    expect(await db.select().from(pages).where(eq(pages.siteId, site.id))).toEqual(afterFirst);
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual(themeAfterFirst);
    expect(await sessionRow(id)).toMatchObject({ builtDirectionId: first.id });

    builtCounts(await buildFromDirection(db, designer, site.id, id, second.id, { replaceDrafts: true }));
    expect((await loadSiteTheme(db, site.id, { preview: true })).customCss).toContain(second.css);
    expect(await sessionRow(id)).toMatchObject({ builtDirectionId: second.id });
  });

  it("needs the AI site creator bought for the Site, after its 2 free briefs (#215)", async () => {
    const { designer, other } = await givenSite();
    const first = await startDesignSession(db, designer, other.id, { brief: "punk" }, standInDesignModel());
    await startDesignSession(db, designer, other.id, { brief: "folk" }, standInDesignModel());
    await expect(startDesignSession(db, designer, other.id, { brief: "stage" }, standInDesignModel())).rejects.toMatchObject({ code: "design-free-briefs-used" });
    const [direction] = await directionsOf(first);
    await expect(buildFromDirection(db, designer, other.id, first, direction.id, { replaceDrafts: true })).rejects.toMatchObject({ code: "creator-not-bought" });
    expect(await sessionRow(first)).toMatchObject({ builtDirectionId: null });

    await grantCreator(db, other.id);
    await buildFromDirection(db, designer, other.id, first, direction.id, { replaceDrafts: true });
    await startDesignSession(db, designer, other.id, { brief: "stage" }, standInDesignModel());
  });

  it("refuses a direction from another session or Site", async () => {
    const { designer, site, other } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    const otherId = await startDesignSession(db, designer, other.id, { brief: "punk" }, standInDesignModel());
    const [theirs] = await directionsOf(otherId);

    await expect(buildFromDirection(db, designer, site.id, id, theirs.id, { replaceDrafts: true })).rejects.toMatchObject({ code: "design-not-found" });
    await expect(buildFromDirection(db, designer, site.id, otherId, theirs.id, { replaceDrafts: true })).rejects.toMatchObject({ code: "design-not-found" });
    await expect(buildFromDirection(db, designer, site.id, "not-a-uuid", theirs.id, { replaceDrafts: true })).rejects.toMatchObject({ code: "design-not-found" });
  });
});

describe("direction preview", () => {
  async function givenDirection() {
    const given = await givenSite();
    const id = await startDesignSession(db, given.designer, given.site.id, { brief: "punk" }, standInDesignModel());
    const [direction] = await directionsOf(id);
    return { ...given, id, direction };
  }

  it("shows the direction's template with the template's tokens and its CSS after the template's own, by signed link", async () => {
    const { site, direction } = await givenDirection();
    const template = findBaseTemplate("photo-hero")!;

    const preview = await loadDesignPreview(db, site.id, designPreviewToken(direction.id, now), now);

    expect(preview).toMatchObject({ directionId: direction.id, template: { id: "photo-hero" } });
    expect("theme" in preview && preview.theme).toEqual({ tokens: template.theme.tokens, customCss: `${template.theme.customCss}\n\n${punk.css}` });
  });

  it("is refused when changed, on another Site, and after a day", async () => {
    const { site, other, direction } = await givenDirection();
    const token = designPreviewToken(direction.id, now);

    expect(await loadDesignPreview(db, other.id, token, now)).toEqual({ refused: "other-site" });
    expect(await loadDesignPreview(db, site.id, token, new Date(now.getTime() + 25 * 3600_000))).toEqual({ refused: "expired" });
    expect(await loadDesignPreview(db, site.id, `${token.slice(0, -2)}xx`, now)).toEqual({ refused: "unknown" });
    expect(await loadDesignPreview(db, site.id, "nope", now)).toEqual({ refused: "unknown" });
  });

  it("serves the template's home Page in its Site frame, with Sample content and the direction's Theme, at /_design/<token>", async () => {
    const { site, direction } = await givenDirection();
    const token = designPreviewToken(direction.id, now);

    const resolved = await resolveSitePath(db, site, ["_design", token], now);
    if ("refused" in resolved || "redirect" in resolved) throw new Error("not served");
    expect(resolved).toMatchObject({ isPreview: true, basePath: `/_design/${token}`, served: { kind: "design-preview", directionId: direction.id } });
    expect(resolved.theme?.customCss).toContain(punk.css);
    expect(resolved.detailPatterns).toMatchObject({ news: "/news/{slug}" });
    expect(resolved.page.components.map((c) => c.type)).toEqual(expect.arrayContaining(["header", "artist-hero", "release-latest", "footer"]));

    const context: ComponentContext = {
      db,
      artistId: site.artistId,
      siteId: site.id,
      now,
      isPreview: true,
      query: new URLSearchParams(),
      basePath: resolved.basePath,
      pageNumber: 1,
      detail: null,
      detailPatterns: resolved.detailPatterns,
      taggedDetailPatterns: resolved.taggedDetailPatterns,
      shown: { address: "/", title: resolved.page.title },
    };
    const html = renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} hooks={resolved.hooks} />);
    expect(html).toContain("Sample release");
    expect(await resolveSitePath(db, site, ["_design", "nope"], now)).toEqual({ refused: "preview", reason: "unknown" });
  });

  it("keeps the link's token out of the logs", () => {
    expect(loggablePath("/_design/abc123?x=1")).toBe("/_design/[redacted]");
    expect(loggablePath("/_design/abc123/page/2")).toBe("/_design/[redacted]/page/2");
  });
});
