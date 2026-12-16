import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "./wireframes";
import { setStaffRoles } from "../admin/staff";
import { matchTheLook } from "../ai/match-look";
import { grantStepPack } from "../ai/creator-purchase";
import type { PageChecker } from "../ai/page-checks";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { designSteps, pages, sites, type DesignCheck } from "../db/schema";
import { discardDraft, editablePage, updatePageSettings } from "../page-builder/page-builder";
import { loadPublishedPage } from "../sites/load-page";
import { pageLayouts, tryAnotherLayout, undoLayout } from "./page-layouts";

const db = useTestDb({ beforeEach, afterAll });

/** A Site built from the default wireframes (so /news is the Card grid), its owner and a Designer and Editor for its Artist. */
async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  const pageAt = async (path: string) => (await db.select().from(pages).where(and(eq(pages.siteId, site.id), eq(pages.path, path))))[0];
  return { owner, designer, editor, site, pageAt };
}

const typesOf = (components: { type: string }[]) => components.map((c) => c.type);
const checkOf = async (siteId: string) => (await db.select({ check: sites.designCheck }).from(sites).where(eq(sites.id, siteId)))[0].check;

describe("Try another layout", () => {
  it("offers the other Page wireframes of the Page's kind, and none for the Site frame", async () => {
    const { designer, pageAt } = await given();

    const news = await pageLayouts(db, designer, (await pageAt("/news")).id);
    expect(news).toMatchObject({ kind: "news", current: { id: "news-card-grid" }, undo: null });
    expect(news!.others.map((w) => w.id)).toEqual(["news-feature-grid", "news-text-index"]);
    expect(await pageLayouts(db, designer, (await pageAt("/_frame")).id)).toBeNull();
  });

  it("knows a Page's kind by its address when it was built before wireframes were recorded", async () => {
    const { designer, pageAt } = await given();
    const gigs = await pageAt("/gigs");
    await db.update(pages).set({ wireframe: null }).where(eq(pages.id, gigs.id));

    const offered = await pageLayouts(db, designer, gigs.id);
    expect(offered).toMatchObject({ kind: "gigs", current: null });
    expect(offered!.others.map((w) => w.id)).toEqual(["gigs-date-list", "gigs-table", "gigs-next-banner", "gigs-archive"]);
  });

  it("swaps the Page's Draft to the other layout for free, keeping its address, title and the live Page", async () => {
    const { designer, site, pageAt } = await given();
    const news = await pageAt("/news");
    await updatePageSettings(db, designer, news.id, { title: "Latest", slug: "news", seoTitle: "", seoDescription: "" });

    await tryAnotherLayout(db, designer, news.id, "news-text-index");

    const { draft } = await editablePage(db, designer, news.id);
    expect(draft).toMatchObject({ path: "/news", title: "Latest" });
    expect(draft.components.map((c) => [c.type, c.props.layout ?? c.props.heading])).toEqual([
      ["hero-banner", "Latest"],
      ["news-list", "headlines"],
    ]);
    // Visitors still see the old layout until the Page is published.
    expect(typesOf((await loadPublishedPage(db, site.id, "/news"))!.components)).toEqual(["hero-banner", "news-list"]);
    expect((await loadPublishedPage(db, site.id, "/news"))!.components[1].props).toMatchObject({ layout: "cards" });
    expect(await pageLayouts(db, designer, news.id)).toMatchObject({ current: { id: "news-text-index" }, undo: { name: "Card grid" } });
    // Free: no AI step is taken.
    expect(await db.select().from(designSteps)).toEqual([]);
  });

  it("refuses a layout of another kind, the layout the Page already has, and people who may not design the Site", async () => {
    const { designer, editor, pageAt } = await given();
    const news = await pageAt("/news");

    await expect(tryAnotherLayout(db, designer, news.id, "gigs-table")).rejects.toMatchObject({ code: "wireframe-unknown" });
    await expect(tryAnotherLayout(db, designer, news.id, "news-card-grid")).rejects.toMatchObject({ code: "wireframe-same" });
    await expect(tryAnotherLayout(db, designer, (await pageAt("/_frame")).id, "news-text-index")).rejects.toMatchObject({ code: "wireframe-unknown" });
    await expect(tryAnotherLayout(db, designer, news.id, "")).rejects.toMatchObject({ code: "wireframe-missing", field: "wireframe" });
    await expect(tryAnotherLayout(db, editor, news.id, "news-text-index")).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("undoes the last swap, putting back the same Components", async () => {
    const { designer, pageAt } = await given();
    const news = await pageAt("/news");
    const before = (await editablePage(db, designer, news.id)).draft.components;
    await tryAnotherLayout(db, designer, news.id, "news-text-index");

    await undoLayout(db, designer, news.id);

    expect((await editablePage(db, designer, news.id)).draft.components).toEqual(before);
    expect(await pageLayouts(db, designer, news.id)).toMatchObject({ current: { id: "news-card-grid" }, undo: null });
    await expect(undoLayout(db, designer, news.id)).rejects.toMatchObject({ code: "wireframe-nothing-to-undo" });
  });

  it("forgets the tried Page wireframe when the Draft is discarded", async () => {
    const { designer, pageAt } = await given();
    const news = await pageAt("/news");
    await tryAnotherLayout(db, designer, news.id, "news-text-index");

    await discardDraft(db, designer, news.id);

    expect(await pageLayouts(db, designer, news.id)).toMatchObject({ kind: "news", current: null, undo: null });
  });

  it("needs the Design check again on a Site designed with AI, but not on one never checked", async () => {
    const { designer, site, pageAt } = await given();
    const news = await pageAt("/news");
    await tryAnotherLayout(db, designer, news.id, "news-text-index");
    expect(await checkOf(site.id)).toBeNull();

    const passed: DesignCheck = { state: "passed", checkedAt: new Date().toISOString(), failures: [] };
    await db.update(sites).set({ designCheck: passed }).where(eq(sites.id, site.id));
    await undoLayout(db, designer, news.id);
    expect(await checkOf(site.id)).toMatchObject({ state: "unchecked" });
  });
});

describe("Match the look", () => {
  it("restyles the Page in one AI step of the Site's own refine session and runs the Design check", async () => {
    const { designer, site, pageAt } = await given();
    await grantStepPack(db, site.id);
    const news = await pageAt("/news");
    await tryAnotherLayout(db, designer, news.id, "news-text-index");
    const checked: string[] = [];
    const checker: PageChecker = {
      async check(toCheck) {
        checked.push(...toCheck.map((p) => p.path));
        return { ok: true, failures: [] };
      },
    };

    const { sessionId, step } = await matchTheLook(db, designer, news.id, standInDesignModel(), { check: { checker, siteOrigin: () => "http://undertones.test" } });

    expect(step).toEqual({ number: 1, ok: true });
    const [taken] = await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    expect(taken).toMatchObject({ status: "done", allowance: "pack" });
    expect(taken.suggestion).toContain('"Text index" layout');
    expect(checked.length).toBeGreaterThan(0);
    expect(await checkOf(site.id)).toMatchObject({ state: "passed" });
  });

  it("is only straight after trying another Page wireframe", async () => {
    const { designer, pageAt } = await given();
    const about = await pageAt("/about");
    await expect(matchTheLook(db, designer, about.id, standInDesignModel())).rejects.toMatchObject({ code: "match-look-not-swapped" });
  });
});
