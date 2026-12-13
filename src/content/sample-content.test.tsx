import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import type { ComponentContext, ComponentDefinition } from "../components/definition";
import { noMedia } from "../components/media";
import { gigArchiveComponent, gigNextComponent, gigOnThisDayComponent, gigUpcomingComponent } from "../components/gigs";
import { newsLatestComponent, newsListComponent } from "../components/news";
import { photoGalleryListComponent } from "../components/photo-galleries";
import { releaseDiscographyComponent, releaseLatestComponent } from "../components/releases";
import { songListComponent } from "../components/songs";
import { videoGalleryListComponent } from "../components/video-galleries";
import { gigs, newsPosts } from "../db/schema";
import { loadArtistMedia, readMediaFile } from "../media/media";
import { SAMPLE_PICTURE_IDS } from "../components/media";
import { hasLiveContent, MOST_SAMPLES, showSamples } from "./sample-content";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");

async function givenEmptyArtist() {
  const workspace = await givenWorkspace(db);
  return givenArtist(db, { workspaceId: workspace.id, name: "New Band" });
}

function contextFor(artistId: string, isPreview: boolean): ComponentContext {
  return {
    db,
    artistId,
    siteId: "00000000-0000-4000-8000-000000000001",
    basePath: "/",
    pageNumber: 1,
    query: new URLSearchParams(),
    now,
    detail: null,
    detailPatterns: { news: "/news/{slug}", gig: "/gigs/{slug}", release: "/music/{slug}" },
    isPreview,
  };
}

async function render<P extends Record<string, unknown>, D>(component: ComponentDefinition<P, D>, context: ComponentContext, settings: Partial<P> = {}) {
  const props = { ...component.defaults, ...settings };
  const data = (await component.load!(props, context)) as D;
  return { data, html: renderToStaticMarkup(<component.render {...props} data={data} media={noMedia} slots={[]} />) };
}

describe("Sample content", () => {
  it("fills every list Component in a preview while the Artist has nothing live", async () => {
    const artist = await givenEmptyArtist();
    const preview = contextFor(artist.id, true);
    for (const component of [newsListComponent, newsLatestComponent, gigUpcomingComponent, gigArchiveComponent, gigOnThisDayComponent, releaseDiscographyComponent, photoGalleryListComponent, videoGalleryListComponent, songListComponent] as ComponentDefinition[]) {
      const { html } = await render(component, preview);
      expect(html, component.type).toMatch(/[Ss]ample/);
    }
    expect((await render(gigNextComponent as ComponentDefinition, preview)).html).toContain("(sample)");
    expect((await render(releaseLatestComponent as ComponentDefinition, preview)).html).toContain("Sample release");
  });

  it("never shows on the live Site", async () => {
    const artist = await givenEmptyArtist();
    const live = contextFor(artist.id, false);
    for (const component of [newsListComponent, newsLatestComponent, gigUpcomingComponent, gigNextComponent, gigArchiveComponent, gigOnThisDayComponent, releaseDiscographyComponent, releaseLatestComponent, photoGalleryListComponent, videoGalleryListComponent, songListComponent] as ComponentDefinition[]) {
      const { html } = await render(component, live);
      expect(html, component.type).not.toMatch(/[Ss]ample/);
    }
  });

  it("gives way to the Artist's real items as soon as it has any of that type live", async () => {
    const artist = await givenEmptyArtist();
    await db.insert(newsPosts).values({ artistId: artist.id, slug: "real", title: "Real news", summary: "", body: [], publishedAt: new Date(now.getTime() - 1000) });
    const { html } = await render(newsListComponent as ComponentDefinition, contextFor(artist.id, true));
    expect(html).toContain("Real news");
    expect(html).not.toContain("Sample news");
  });

  it("leaves a filter that matches nothing to the list's own empty message", async () => {
    const artist = await givenEmptyArtist();
    await db.insert(gigs).values({ artistId: artist.id, slug: "old", date: "2020-01-01", venue: "Old Hall", city: "Derry", country: "UK", status: "on-sale", publishedAt: now });
    const preview = contextFor(artist.id, true);
    expect(await showSamples(preview, "gig", 0)).toBe(false);
    expect(await hasLiveContent(db, artist.id, "gig", now)).toBe(true);
    expect((await render(gigUpcomingComponent as ComponentDefinition, preview)).html).not.toContain("(sample)");
  });

  it("does not count news scheduled for later as live", async () => {
    const artist = await givenEmptyArtist();
    await db.insert(newsPosts).values({ artistId: artist.id, slug: "later", title: "Later", summary: "", body: [], publishedAt: new Date(now.getTime() + 86_400_000) });
    expect(await hasLiveContent(db, artist.id, "news", now)).toBe(false);
  });

  it("shows at most a handful of items, however long the list", async () => {
    const artist = await givenEmptyArtist();
    const { data } = await render(newsListComponent as ComponentDefinition<Record<string, unknown>, { posts: unknown[] }>, contextFor(artist.id, true));
    expect(data.posts.length).toBe(MOST_SAMPLES);
  });

  it("gives way to a real upcoming Gig", async () => {
    const artist = await givenEmptyArtist();
    await db.insert(gigs).values({ artistId: artist.id, slug: "soon", date: "2027-01-20", venue: "Ulster Hall", city: "Belfast", country: "UK", status: "on-sale", publishedAt: now });
    const { html } = await render(gigUpcomingComponent as ComponentDefinition, contextFor(artist.id, true));
    expect(html).toContain("Ulster Hall");
    expect(html).not.toContain("(sample)");
  });

  it("keeps to a discography's chosen kind of Release", async () => {
    const artist = await givenEmptyArtist();
    const { data } = await render(releaseDiscographyComponent as ComponentDefinition<Record<string, unknown>, { releases: { type: string }[] }>, contextFor(artist.id, true), { type: "single" });
    expect(data.releases.length).toBeGreaterThan(0);
    expect(new Set(data.releases.map((r) => r.type))).toEqual(new Set(["single"]));
  });

  it("draws grey pictures inline, which no media address serves and Content cannot use", async () => {
    const artist = await givenEmptyArtist();
    const { html } = await render(newsListComponent as ComponentDefinition, contextFor(artist.id, true), { layout: "cards" });
    expect(html).toContain('src="data:image/svg+xml,');
    expect(html).not.toContain(`/_media/${SAMPLE_PICTURE_IDS[0]}`);
    expect((await loadArtistMedia(db, artist.id, [SAMPLE_PICTURE_IDS[0]!])).size).toBe(0);
    expect(await readMediaFile(db, artist.id, SAMPLE_PICTURE_IDS[0]!, "w1280.webp")).toBeNull();
  });
});
