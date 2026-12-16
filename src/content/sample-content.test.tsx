import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import type { ComponentContext, ComponentDefinition } from "../components/definition";
import { noMedia } from "../components/media";
import { gigArchiveComponent, gigNextComponent, gigOnThisDayComponent, gigUpcomingComponent } from "../components/gigs";
import { newsLatestComponent, newsListComponent } from "../components/news";
import { photoGalleryComponent, photoGalleryHeaderComponent, photoGalleryListComponent } from "../components/photo-galleries";
import { releaseArtworkComponent, releaseDiscographyComponent, releaseLatestComponent, releaseLinksComponent } from "../components/releases";
import { songListComponent, songReleasesComponent } from "../components/songs";
import { videoGalleryComponent, videoGalleryHeaderComponent, videoGalleryListComponent } from "../components/video-galleries";
import { videoPicksComponent } from "../components/video-picks";
import { newsPostCoverComponent } from "../components/news";
import { gigGalleryComponent } from "../components/gigs";
import type { DetailItem } from "../components/definition";
import { sampleNewsPost } from "./news-public";
import { sampleGig } from "./gigs-public";
import { sampleRelease } from "./releases-public";
import { sampleGallery } from "./photo-galleries-public";
import { sampleVideoGallery } from "./video-galleries-public";
import { sampleSong } from "./songs-public";
import { gigs, newsPosts } from "../db/schema";
import { loadArtistMedia, readMediaFile } from "../media/media";
import { SAMPLE_PICTURE_IDS } from "../components/media";
import { artistBioComponent, artistHeroComponent, artistLinksComponent, bookingContactComponent, downloadsComponent, lineupGridComponent, pressPhotosComponent, pressQuotesComponent, techRiderComponent } from "../components/artist";
import { socialIconsComponent } from "../components/site-chrome";
import { linkListComponent } from "../components/link-list";
import { fanStoriesComponent } from "../components/fan-stories";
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
  it("fills the single-item Components in a preview while the Artist has nothing of that type live, never on the live Site", async () => {
    const artist = await givenEmptyArtist();
    const single = [photoGalleryComponent, videoGalleryComponent, releaseLinksComponent, videoPicksComponent] as ComponentDefinition[];
    for (const component of single) {
      const { html } = await render(component, contextFor(artist.id, true));
      expect(html, component.type).toMatch(/[Ss]ample/);
      expect((await render(component, contextFor(artist.id, false))).html, component.type).toBe("");
    }
    // Sample videos are grey stills, never a player for a made-up video.
    const videos = (await render(videoGalleryComponent as ComponentDefinition, contextFor(artist.id, true))).html;
    expect(videos).not.toContain("<iframe");
    expect(videos).toContain("data:image/svg+xml");
    expect((await render(photoGalleryComponent as ComponentDefinition, contextFor(artist.id, true))).html.match(/<img/g)).toHaveLength(6);
  });

  it("fills the Artist, social, link list and fan story Components in a preview while nothing is filled in, never on the live Site", async () => {
    const artist = await givenEmptyArtist();
    const components = [
      artistBioComponent,
      artistHeroComponent,
      artistLinksComponent,
      bookingContactComponent,
      downloadsComponent,
      lineupGridComponent,
      pressPhotosComponent,
      pressQuotesComponent,
      techRiderComponent,
      socialIconsComponent,
      linkListComponent,
      fanStoriesComponent,
    ] as ComponentDefinition[];
    for (const component of components) {
      const preview = (await render(component, contextFor(artist.id, true))).html;
      const live = (await render(component, contextFor(artist.id, false))).html;
      expect(preview, component.type).toMatch(/[Ss]ample|lorem|example\.com|instagram\.com|data:image\/svg/);
      expect(live, component.type).not.toMatch(/[Ss]ample|lorem|example\.com|instagram\.com|data:image\/svg/);
    }
  });

  it("gives each Detail layout's made-up item sample pictures and words", async () => {
    const artist = await givenEmptyArtist();
    const today = "2026-12-13";
    const withDetail = (detail: DetailItem) => ({ ...contextFor(artist.id, true), detail });
    const cases: [ComponentDefinition, DetailItem, RegExp][] = [
      [newsPostCoverComponent as ComponentDefinition, { type: "news", post: await sampleNewsPost(db, artist.id, now) }, /data:image\/svg/],
      [releaseArtworkComponent as ComponentDefinition, { type: "release", release: await sampleRelease(db, artist.id, today) }, /data:image\/svg/],
      [releaseLinksComponent as ComponentDefinition, { type: "release", release: await sampleRelease(db, artist.id, today) }, /Spotify/],
      [photoGalleryHeaderComponent as ComponentDefinition, { type: "photo-gallery", gallery: await sampleGallery(db, artist.id, today) }, /6 photos/],
      [photoGalleryComponent as ComponentDefinition, { type: "photo-gallery", gallery: await sampleGallery(db, artist.id, today) }, /Sample caption 1/],
      [videoGalleryHeaderComponent as ComponentDefinition, { type: "video-gallery", gallery: await sampleVideoGallery(db, artist.id, today) }, /3 videos/],
      [songReleasesComponent as ComponentDefinition, { type: "song", song: await sampleSong(db, artist.id) }, /Sample release/],
      [gigGalleryComponent as ComponentDefinition, { type: "gig", gig: await sampleGig(db, artist.id, today) }, /#sample-photos/],
    ];
    for (const [component, detail, expected] of cases) expect((await render(component, withDetail(detail))).html, component.type).toMatch(expected);
  });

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

describe("Sample content in a New Site wizard's previews (#295)", () => {
  it("names an Artist not made yet, and leads with the photos given for the Site", async () => {
    const photo = { id: "11111111-1111-4111-8111-111111111111", kind: "image" as const, title: "band.png", alt: "", width: null, height: null, src: "/_wizard-photo/t/1", srcSet: "", caption: "", credit: "", focus: null };
    const context = { ...contextFor("00000000-0000-4000-8000-000000000000", true), previewArtist: { name: "Brand New Band", photos: [photo] } };
    const { html } = await render(artistHeroComponent, context, { showName: true });
    expect(html).toContain("Brand New Band");
    expect(html).toContain('src="/_wizard-photo/t/1"');
  });
});
