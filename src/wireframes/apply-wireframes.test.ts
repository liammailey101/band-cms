import { and, asc, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { componentInstances, pages, sites } from "../db/schema";
import { editablePage, listSitePages } from "../page-builder/page-builder";
import { loadPublishedPage } from "../sites/load-page";
import { loadSiteTheme } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { applyWireframes } from "./apply-wireframes";
import type { WireframeChoice } from "./wireframes";

const db = useTestDb({ beforeEach, afterAll });

const choice: WireframeChoice = { site: "side-nav", pages: [{ kind: "news", wireframe: "news-card-grid" }, { kind: "releases", wireframe: "releases-cover-grid" }] };
const css = ".c-header { letter-spacing: 0.1em; }";

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Main", subdomain: "undertones" }).returning({ id: sites.id, name: sites.name });
  return { owner, site };
}

describe("building a Site from wireframes", () => {
  it("makes its Pages, Site frame and Detail layouts live, with the greyscale tokens and the look's CSS as published Theme version 1", async () => {
    const { owner, site } = await given();

    await db.transaction((tx) => applyWireframes(tx, site, choice, { createdBy: owner.id, customCss: css }));

    const listed = (await listSitePages(db, owner, site.id)).items;
    expect(listed.filter((p) => !p.detailOf && !p.isFrame).map((p) => [p.path, p.title])).toEqual(expect.arrayContaining([["/", "Main"], ["/news", "News"], ["/releases", "Music"], ["/not-found", "Page not found"]]));
    expect(listed.filter((p) => p.detailOf).map((p) => p.detailOf).sort()).toEqual(["news", "release"]);
    expect(listed.filter((p) => p.isFrame)).toHaveLength(1);
    expect(listed.every((p) => p.status === "published")).toBe(true);

    const [frame] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, site.id), eq(pages.isFrame, true)));
    const live = await db.select().from(componentInstances).where(eq(componentInstances.pageId, frame.id)).orderBy(asc(componentInstances.position));
    expect(live.map((c) => c.type)).toEqual(["header", "page-content", "footer"]);
    expect(live[0].props).toMatchObject({ arrangement: "side", navigation: "Home | /\nNews | /news\nMusic | /releases" });
    // The editor sees the same Components, with the same ids.
    expect((await editablePage(db, owner, frame.id)).draft.components.map((c) => c.id)).toEqual(live.map((c) => c.id));

    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: WIREFRAME_TOKENS, customCss: css });
    // Each Page remembers its Page wireframe, for Try another layout; the frame and Detail layouts have none.
    const recorded = await db.select({ path: pages.path, wireframe: pages.wireframe }).from(pages).where(eq(pages.siteId, site.id));
    expect(Object.fromEntries(recorded.map((p) => [p.path, p.wireframe]))).toMatchObject({ "/": "hero-led", "/news": "news-card-grid", "/releases": "releases-cover-grid", "/news/{slug}": null, "/_frame": null });
  });

  it("can make everything a Draft and the Theme unpublished, so nothing is live until the Designer publishes", async () => {
    const { owner, site } = await given();

    await db.transaction((tx) => applyWireframes(tx, site, choice, { createdBy: owner.id, customCss: css, publish: false }));

    const listed = (await listSitePages(db, owner, site.id)).items;
    // Home, News, Music, Page not found, two Detail layouts and the Site frame.
    expect(listed).toHaveLength(7);
    expect(listed.every((p) => p.status !== "published")).toBe(true);
    expect(await loadPublishedPage(db, site.id, "/")).toBeNull();
    const [home] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, site.id), eq(pages.path, "/")));
    expect((await editablePage(db, owner, home.id)).draft.components.map((c) => c.type)).toEqual(["artist-hero", "gig-next", "release-latest", "news-latest", "mailing-list"]);

    const [row] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, site.id));
    expect(row.published).toBeNull();
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: WIREFRAME_TOKENS, customCss: css });
  });
});
