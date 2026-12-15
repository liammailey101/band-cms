import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { componentInstances, pages, sites, themeVersions } from "../db/schema";
import { editablePage, listSitePages, updatePageSettings } from "../page-builder/page-builder";
import { loadSiteTheme } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { findBaseTemplate } from "./base-templates";

const db = useTestDb({ beforeEach, afterAll });

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  return { workspace, owner, artist };
}

describe("starting a Site from a Base template", () => {
  it("gives a blank Site only its home Page and the greyscale wireframe Theme", async () => {
    const { workspace, owner, artist } = await given();
    const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones", template: "blank" });
    expect((await listSitePages(db, owner, site.id)).items.map((p) => p.path)).toEqual(["/"]);
    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: WIREFRAME_TOKENS, customCss: "" });
  });

  it("copies the template's Pages, Site frame, Detail layouts and Theme, all live", async () => {
    const { workspace, owner, artist } = await given();
    const template = findBaseTemplate("photo-hero")!;
    const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones", template: "photo-hero" }, { createdBy: owner.id });

    const listed = (await listSitePages(db, owner, site.id)).items;
    expect(listed.filter((p) => !p.detailOf && !p.isFrame).map((p) => p.path).sort()).toEqual(template.pages.map((p) => p.path).sort());
    expect(listed.filter((p) => p.detailOf).map((p) => p.detailOf).sort()).toEqual(Object.keys(template.detailLayouts).sort());
    expect(listed.filter((p) => p.isFrame)).toHaveLength(1);
    expect(listed.every((p) => p.status === "published")).toBe(true);
    // The home Page carries the Site's name.
    expect(listed.find((p) => p.path === "/")?.title).toBe("Main");

    const [home] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, site.id), eq(pages.path, "/")));
    const live = await db.select().from(componentInstances).where(eq(componentInstances.pageId, home.id)).orderBy(asc(componentInstances.position));
    expect(live.map((c) => c.type)).toEqual(["artist-hero", "gig-next", "release-latest", "news-latest", "mailing-list"]);
    // The editor sees the same Components, with the same ids.
    expect((await editablePage(db, owner, home.id)).draft.components.map((c) => c.id)).toEqual(live.map((c) => c.id));
    // A layout Component's children name it by place on the live Page (the release Detail layout's columns).
    const [layout] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, site.id), eq(pages.detailOf, "release")));
    const inLayout = await db.select().from(componentInstances).where(eq(componentInstances.pageId, layout.id)).orderBy(asc(componentInstances.position));
    expect(inLayout.map((c) => [c.type, c.parentPosition, c.slot])).toEqual([
      ["release-header", null, 0],
      ["columns", null, 0],
      ["release-artwork", 1, 0],
      ["release-links", 1, 1],
      ["release-tracklist", 1, 1],
      ["release-story", null, 0],
      ["release-credits", null, 0],
    ]);

    expect(await loadSiteTheme(db, site.id)).toEqual(template.theme);
    const [{ published }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));
    expect(published).toBe(1);
    expect((await db.select().from(themeVersions).where(eq(themeVersions.siteId, site.id)))[0].createdBy).toBe(owner.id);
  });

  it("makes copies: changing one Site's Pages leaves another Site from the same template, and the template, alone", async () => {
    const { workspace, owner, artist } = await given();
    const first = await createSite(db, workspace.id, artist.id, { name: "One", subdomain: "one", template: "photo-hero" });
    const second = await createSite(db, workspace.id, artist.id, { name: "Two", subdomain: "two", template: "photo-hero" });
    const [news] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, first.id), eq(pages.path, "/news")));
    await updatePageSettings(db, owner, news.id, { title: "Latest", slug: "latest", seoTitle: "", seoDescription: "" });
    expect((await listSitePages(db, owner, second.id)).items.find((p) => p.path === "/news")?.title).toBe("News");
    expect(findBaseTemplate("photo-hero")!.pages.find((p) => p.path === "/news")?.title).toBe("News");
    // Component ids are new for every Site.
    const ids = async (siteId: string) =>
      (await db.select({ id: componentInstances.id }).from(componentInstances).innerJoin(pages, eq(componentInstances.pageId, pages.id)).where(eq(pages.siteId, siteId))).map((r) => r.id);
    const firstIds = new Set(await ids(first.id));
    expect((await ids(second.id)).some((id) => firstIds.has(id))).toBe(false);
  });

  it("refuses a template that doesn't exist, making no Site", async () => {
    const { workspace, artist } = await given();
    await expect(createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones", template: "nope" })).rejects.toMatchObject({ code: "template-unknown" });
    expect(await db.select().from(sites)).toHaveLength(0);
  });
});
