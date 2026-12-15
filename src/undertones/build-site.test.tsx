import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { resolveMedia, type MediaLookup } from "../components/media";
import { PageView } from "../components/page-view";
import { mediaIdsOf } from "../components/registry";
import { loadArtistMedia } from "../media/media";
import { liveArtistProfile } from "../content/artist-profile";
import { createNewsPost, publishNewsPost, saveNewsDraft } from "../content/news";
import { newsPosts, photoGalleries, videoGalleries } from "../db/schema";
import { eq } from "drizzle-orm";
import { diskStorage } from "../media/storage";
import { createDetailLayout, editablePage, openSiteFrame, publishPage, updateComponent, updatePageSettings } from "../page-builder/page-builder";
import { createSong, publishSong } from "../content/songs";
import { createRelease, publishRelease, type ReleaseDraftInput } from "../content/releases";
import { loadPublishedPage } from "../sites/load-page";
import { resolveSitePath } from "../sites/resolve-path";
import { checkCustomCss } from "../themes/custom-css";
import { loadSiteTheme, themeForDesign } from "../themes/themes";
import { contrastRatio, parseTokens } from "../themes/tokens";
import { buildUndertonesSite } from "./build-site";
import { UNDERTONES_CSS, UNDERTONES_TOKENS } from "./site-design";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenUndertones() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "The Undertones", subdomain: "undertones" })), artistId: artist.id };
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-undertones-")));
  return { owner, artist, site, storage };
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns } = resolved;
  const shown = { address: resolved.hooks.page, title: resolved.page.title };
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns, shown };
  // As the Site route does: the media the Page's settings name.
  const found = await loadArtistMedia(db, site.artistId, mediaIdsOf(resolved.page));
  const media: MediaLookup = (id) => {
    const item = typeof id === "string" ? found.get(id) : undefined;
    return item ? resolveMedia(item) : null;
  };
  return renderToStaticMarkup(<PageView page={resolved.page} media={media} data={await loadPageData(resolved.page, context)} />);
}

// Each test builds the whole Site (about 2s on CI, more on a busy runner), past the 5s default when the runner is slow.
describe("building the Undertones Site's design", { timeout: 20_000 }, () => {
  it("uses a Theme that passes the Theme's own checks and customer CSS that passes the CSS check", () => {
    expect(parseTokens(UNDERTONES_TOKENS)).toEqual({ ok: true, tokens: UNDERTONES_TOKENS });
    expect(checkCustomCss(UNDERTONES_CSS)).toMatchObject({ ok: true });
  });

  it("gives each section its old colour in readable contrast, and leaves the logo unwashed on the home Page", () => {
    // The old site's section colours (project design brief); the home Page keeps the Theme's gold.
    const sections = [...UNDERTONES_CSS.matchAll(/((?:\[data-section="[a-z-]+"\],?\s*)+)\{ --bc-color-primary: (#[0-9a-f]{6}); --bc-color-link: (#[0-9a-f]{6}); \}/g)].flatMap(
      ([, selectors, primary, link]) => [...selectors.matchAll(/data-section="([a-z-]+)"/g)].map(([, section]) => [section, primary, link] as const),
    );
    expect(Object.fromEntries(sections.map(([section, primary]) => [section, primary]))).toEqual({
      news: "#dc593e",
      "tour-dates": "#cb58a5",
      music: "#8b72e7",
      videos: "#0c93d4",
      photos: "#199d95",
      "rocking-humdingers-club": "#549f25",
      "press-kit": "#ca8a04",
      contact: "#8a94a6",
      privacy: "#8a94a6",
      cookies: "#8a94a6",
      accessibility: "#8a94a6",
      terms: "#8a94a6",
    });
    for (const [, primary, link] of sections) {
      expect(contrastRatio(link, UNDERTONES_TOKENS.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(primary, UNDERTONES_TOKENS.onPrimary)).toBeGreaterThanOrEqual(4.5);
    }
    expect(UNDERTONES_CSS).toContain('[data-page="/"] .c-header__brand::after { content: none; }');
  });

  it("publishes the Theme, logo and Site frame, and changes nothing when run again", async () => {
    const { owner, artist, site, storage } = await givenUndertones();
    const first = await buildUndertonesSite(db, owner, site.id, { storage });
    expect(first.changed).toEqual([
      "image logo.png",
      "image banner.jpg",
      "image home-hero.jpg",
      "profile logo",
      "Theme",
      "Site frame",
      "home Page",
      "Page /news",
      "Page /tour-dates",
      "Page /music",
      "Page /music/songs",
      "Page /photos",
      "Page /videos",
      "Page /rocking-humdingers-club",
      "Page /rocking-humdingers-club/join",
      "Page /rocking-humdingers-club/account",
      "Page /contact",
      "Page /press-kit",
      "Page /search",
      "Page /terms",
      "Page /not-found",
      "Detail layout /news/{slug}",
      "Detail layout /tour-dates/reviews/{slug}",
      "Detail layout /rocking-humdingers-club/{slug}",
      "Detail layout /music/{slug}",
      "Detail layout /music/songs/{slug}",
      "Detail layout /photos/{slug}",
      "Detail layout /videos/{slug}",
      "redirects",
    ]);

    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: UNDERTONES_TOKENS, customCss: UNDERTONES_CSS });
    expect((await liveArtistProfile(db, artist.id))?.logo).toBe(first.images.logo);

    const html = await visit(site, "/news");
    expect(html).toContain('alt="The Undertones home"');
    expect(html).toContain('<nav class="c-header__nav c-header__nav--full-screen" aria-label="Main">');
    expect(html).toContain('<a href="/news" class="c-header__link" aria-current="page">News</a>');
    expect(html).toContain('href="https://the-undertones.tmstor.es/" class="c-header__link" target="_blank" rel="noopener">Shop');
    expect(html).toContain('class="c-header__link c-header__link--search"');
    expect(html).toContain('<p class="c-footer__text">© 2026 Do The Fast Ltd</p>');
    expect(html).toContain('<a href="/privacy" class="c-footer__link">Privacy &amp; cookies</a>');
    // No announcement until an Editor writes one.
    expect(html).not.toContain("c-announcement-bar");

    // The home Page: the band photo in its own shape with the VHS effect, under a main heading for screen readers,
    // leading with the latest News post, which the News boxes below leave out (but show first on phones).
    for (const [title, day] of [["Older news", "2026-11-01T12:00:00Z"], ["Big news", "2026-12-01T12:00:00Z"]]) {
      const post = await createNewsPost(db, owner, site.artistId, { title });
      await givenPublishable(db, "news", site.artistId, post.id);
      await publishNewsPost(db, owner, site.artistId, post.id, { goLiveAt: new Date(day), now });
    }
    // Then the newest videos, with "All videos →" beside the heading.
    await db.insert(videoGalleries).values({
      artistId: site.artistId,
      slug: "promos",
      title: "Promos",
      date: "1978-09-01",
      publishedAt: now,
      videos: [{ source: "youtube", ref: "aaaaaaaaaaa", title: "Teenage Kicks", description: "", captions: null }],
    });
    const home = await visit(site, "/");
    expect(home).toMatch(/c-news-latest--boxes[\s\S]*<section class="c-video-picks"><div class="c-video-picks__head"><h2 class="c-video-picks__heading">Videos<\/h2><a class="c-video-picks__more" href="\/videos">All videos/);
    expect(home).toContain('<h3 class="c-video-picks__title">Teenage Kicks</h3>');
    expect(home).toContain('<h2 class="c-hero-banner__featured-title"><a href="/news/big-news">Big news</a></h2>');
    expect(home).toMatch(/<section class="c-news-latest c-news-latest--boxes"><h2 class="c-news-latest__heading">News<\/h2><div class="c-news-latest__boxes"><ul class="c-news-latest__column c-news-latest__column--featured">[\s\S]*Big news[\s\S]*Older news/);
    expect(home).toContain('<section class="c-hero-banner c-hero-banner--photo c-hero-banner--vhs c-hero-banner--fade">');
    expect(home).toContain('<h1 class="bc-visually-hidden">The Undertones</h1>');
    expect(home).toContain(`/_media/${first.images.homeHero}/`);

    // The old site's addresses go where they went before.
    const song = await createSong(db, owner, site.artistId, { title: "Teenage Kicks", slug: "", writers: "", notes: "", lyrics: "" });
    await publishSong(db, owner, site.artistId, song.id);
    const sentTo = async (address: string) => {
      const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
      return "redirect" in resolved ? resolved.redirect : "refused" in resolved ? 404 : 200;
    };
    expect(await sentTo("/gallery/derry")).toBe("/photos/derry");
    expect(await sentTo("/tour-dates/1979-ulster-hall")).toBe("/tour-dates");
    expect(await sentTo("/discography")).toBe("/music");
    expect(await sentTo("/teenage-kicks")).toBe("/music/songs/teenage-kicks");
    expect(await sentTo("/no-such-song")).toBe(404);
    expect(await sentTo("/smarter-than-you")).toBe("/music/songs/smarter-than-u");

    // Tour dates (#88): upcoming shows, past shows paged in place, live reviews at their old addresses.
    const review = await createNewsPost(db, owner, site.artistId, { title: "Live at the Ulster Hall" });
    await saveNewsDraft(db, owner, site.artistId, review.id, { title: "Live at the Ulster Hall", slug: "", summary: "A night to remember", body: "Loud.", coverImage: "", tags: "live review", author: "Mickey" });
    await givenPublishable(db, "news", site.artistId, review.id);
    await publishNewsPost(db, owner, site.artistId, review.id, { goLiveAt: new Date("2026-11-20T12:00:00Z"), now });
    const tourDates = await visit(site, "/tour-dates");
    expect(tourDates).toContain('<h1 class="c-hero-banner__heading">Tour dates</h1>');
    expect(tourDates).toContain('<h2 class="c-gig-upcoming__heading">Upcoming shows</h2>');
    expect(tourDates).toContain("No upcoming shows at the moment — check back soon.");
    expect(tourDates).not.toContain("Past shows");
    expect(tourDates).toMatch(/<section class="c-news-list c-news-list--cards" id="live-reviews"><h2 class="c-news-list__heading">Live reviews<\/h2>[\s\S]*href="\/tour-dates\/reviews\/live-at-the-ulster-hall"/);
    const reviewPage = await visit(site, "/tour-dates/reviews/live-at-the-ulster-hall");
    expect(reviewPage).toMatch(/<header class="c-news-post-header c-news-post-header--byline-first"><p class="c-news-post-header__date">[\s\S]*20 November 2026[\s\S]*By Mickey[\s\S]*<h1>Live at the Ulster Hall<\/h1>/);
    expect(reviewPage).toContain('<a class="c-breadcrumbs__link" href="/tour-dates">Tour dates</a>');
    expect(reviewPage).toContain('<p class="c-back-link"><a href="/tour-dates">');

    const newsNow = await visit(site, "/news");
    const versions = (await themeForDesign(db, owner, site.id)).versions.length;
    const again = await buildUndertonesSite(db, owner, site.id, { storage });
    expect(again).toEqual({ images: first.images, changed: [] });
    expect((await themeForDesign(db, owner, site.id)).versions.length).toBe(versions);
    expect(await visit(site, "/news")).toBe(newsNow);
    expect(await visit(site, "/")).toBe(home);
    expect(await visit(site, "/tour-dates")).toBe(tourDates);
  });

  it("keeps the announcement an Editor wrote when run again, and stops while the frame has unpublished changes", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    const { id: frame } = await openSiteFrame(db, owner, site.id);
    const bar = (await editablePage(db, owner, frame)).draft.components.find((c) => c.type === "announcement-bar")!;
    await updateComponent(db, owner, frame, bar.id, form({ message: "New album out now", linkLabel: "Read more →", link: "/news", dismissable: "on" }));
    // Never puts someone's unfinished frame changes live.
    await expect(buildUndertonesSite(db, owner, site.id, { storage })).rejects.toThrow(/unpublished changes/);
    await publishPage(db, owner, frame);

    expect((await buildUndertonesSite(db, owner, site.id, { storage })).changed).toEqual([]);
    expect(await visit(site, "/news")).toContain("New album out now");
  });

  it("makes the Music page (#90): Releases grouped as the old page grouped them, and each Release's page", async () => {
    const { owner, site, storage } = await givenUndertones();
    const { images } = await buildUndertonesSite(db, owner, site.id, { storage });
    const release = async (input: Partial<ReleaseDraftInput>) => {
      const made = await createRelease(db, owner, site.artistId, {
        title: "", slug: "", type: "album", releaseDate: "1979-05-13", label: "", artwork: "", tracks: [], streamingLinks: {},
        buyLinks: "", smartLink: "", preSaveLink: "", story: "", credits: "", personnel: "", ...input,
      });
      await givenPublishable(db, "release", site.artistId, made.id);
      await publishRelease(db, owner, site.artistId, made.id);
    };
    await release({ title: "Teenage Kicks", type: "single", releaseDate: "1978-09-01", label: "Good Vibrations" });
    await release({ title: "Hypnotised", releaseDate: "1980-04-01", label: "Sire" });
    await release({
      title: "The Undertones",
      label: "Sire",
      artwork: images.banner,
      tracks: [
        { title: "Family Entertainment", length: "2:31", lyrics: "" },
        { title: "Jimmy Jimmy", length: "2:46", lyrics: "" },
      ],
      streamingLinks: { spotify: "https://open.spotify.com/album/3ZwDdo2e8CPh1WHqkwk2ZB", "apple-music": "https://music.apple.com/gb/album/the-undertones/1234567", tidal: "https://tidal.com/album/1" },
      story: "Recorded at Eden Studios.",
      credits: "Produced by Roger Bechirian\nEngineered by Mike Stavrou",
    });
    await release({ title: "Cher O'Bowlies", type: "compilation", releaseDate: "1986-06-01", label: "EMI" });
    for (const [title, lyrics] of [["Jimmy Jimmy", "Jimmy Jimmy"], ["Family Entertainment", ""]]) {
      const song = await createSong(db, owner, site.artistId, { title, slug: "", writers: "O'Neill", notes: "", lyrics });
      await publishSong(db, owner, site.artistId, song.id);
    }

    const music = await visit(site, "/music");
    expect(music).toContain('<h1 class="c-hero-banner__heading">Music</h1>');
    const headings = [...music.matchAll(/c-release-discography__group-heading">([^<]+)/g)].map((m) => m[1]);
    expect(headings).toEqual(["Studio Albums", "Singles", "Compilations"]);
    expect(music).toMatch(/<p class="c-release-discography__meta">Studio Album · <time dateTime="1980-04-01">1980<\/time> · Sire<\/p><h3 class="c-release-discography__title"><a href="\/music\/hypnotised">Hypnotised<\/a><\/h3>[\s\S]*The Undertones/);
    expect(music).toMatch(/<p class="c-release-discography__more"><a href="\/music\/songs">All songs, A–Z<span aria-hidden="true"> →<\/span><\/a><\/p>/);

    const page = await visit(site, "/music/the-undertones");
    expect(page).toMatch(/<header class="c-release-header c-release-header--meta-first"><p class="c-release-header__meta">Studio Album · <time dateTime="1979-05-13">1979<\/time> · Sire<\/p><h1>The Undertones<\/h1><script type="application\/ld\+json">[^<]*<\/script><\/header>/);
    expect(page).toMatch(/<div class="c-columns c-columns--2 c-columns--fit-first"><div class="c-columns__column"><figure class="c-release-artwork c-release-artwork--square">[\s\S]*<\/figure><\/div><div class="c-columns__column"><section class="c-release-links c-release-links--players"/);
    // Players only for the services that have one; Tidal is left out.
    expect(page).toContain('<p class="c-release-links__players-label">Listen on</p>');
    expect([...page.matchAll(/c-release-links__player-button[^>]*>(?:<[^>]+>)*([A-Za-z ]+)</g)].map((m) => m[1])).toEqual(["Spotify", "Apple Music"]);
    expect(page).not.toContain("TIDAL");
    // Numbered tracks; only songs with lyrics link to their page.
    expect(page).toMatch(/<span class="c-release-tracklist__number" aria-hidden="true">1<\/span><span class="c-release-tracklist__title">Family Entertainment<\/span>/);
    expect(page).toContain('<span class="c-release-tracklist__title"><a href="/music/songs/jimmy-jimmy">Jimmy Jimmy</a></span>');
    expect(page).not.toContain("2:31");
    expect(page).toContain('<h2>The story behind the record</h2>');
    expect(page).toMatch(/<h2>Credits<\/h2><p class="c-release-credits__text">Produced by Roger Bechirian\nEngineered by Mike Stavrou<\/p>/);
    expect(page).toContain('<a class="c-breadcrumbs__link" href="/music">Music</a>');
    expect(page).toContain('<p class="c-back-link"><a href="/music">');
  });

  it("makes the Songs pages (#90): every Song A to Z by letter, lyrics to open where there are some, and each Song's page", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    for (const [title, lyrics, writers] of [
      ["Jimmy Jimmy", "Jimmy Jimmy\nJimmy Jimmy\n\nSecond verse", "O'Neill"],
      ["(She's A) Runaround", "", ""],
      ["The Love Parade", "Love parade", "O'Neill, O'Neill"],
      ["Julie Ocean", "", "O'Neill"],
    ]) {
      const song = await createSong(db, owner, site.artistId, { title, slug: "", writers, notes: "", lyrics });
      await publishSong(db, owner, site.artistId, song.id);
    }

    const songs = await visit(site, "/music/songs");
    expect(songs).toContain('<h1 class="c-hero-banner__heading">Songs &amp; Lyrics</h1>');
    expect(songs).toContain('<a class="c-breadcrumbs__link" href="/music">Music</a>');
    expect(songs).toContain('<p class="c-song-list__intro">4 songs. Click any song with a ♫ to read the lyrics.</p>');
    // Titles not starting with a letter go under #; "The" is filed under T.
    expect([...songs.matchAll(/c-song-list__letter">([^<]+)/g)].map((m) => m[1])).toEqual(["#", "J", "T"]);
    // A Song with lyrics opens them (its page without JavaScript); one without is plain text.
    expect(songs).toMatch(/<a class="c-song-list__lyrics-link" href="\/music\/songs\/jimmy-jimmy" data-song="\d+">Jimmy Jimmy<span class="c-song-list__mark" aria-hidden="true"> ♫<\/span><span class="bc-visually-hidden"> \(lyrics\)<\/span><\/a>/);
    expect(songs).toContain('<span class="c-song-list__title c-song-list__title--no-lyrics">Julie Ocean</span>');

    const song = await visit(site, "/music/songs/jimmy-jimmy");
    expect(song).toContain('<p class="c-hero-banner__heading">Music</p>');
    expect(song).toMatch(/<header class="c-song-header c-song-header--writers-first"><p class="c-song-header__writers">Written by O&#x27;Neill<\/p><h1>Jimmy Jimmy<\/h1><\/header>/);
    expect(song).toContain('<h2>Lyrics</h2>');
    expect(song).toContain('<a class="c-breadcrumbs__link" href="/music/songs">Songs &amp; Lyrics</a>');
    expect(song).toContain('<p class="c-back-link"><a href="/music/songs">');
    // Every Song has a page, lyrics or not.
    expect(await visit(site, "/music/songs/julie-ocean")).toContain("<h1>Julie Ocean</h1>");
  });

  it("makes the Photos and Videos pages (#91): galleries in their hand-set order as cards, each gallery's photos in rows and videos as posters", async () => {
    const { owner, site, storage } = await givenUndertones();
    const { images } = await buildUndertonesSite(db, owner, site.id, { storage });
    const photo = (media: string, caption = "", credit = "") => ({ media, caption, credit });
    const photoIds = [images.banner, images.homeHero, images.logo, images.banner, images.homeHero];
    await db.insert(photoGalleries).values([
      { artistId: site.artistId, slug: "derry", title: "Derry", date: "1979-01-01", description: "Early days in Derry.", publishedAt: now, listPosition: 2, photos: photoIds.map((m, i) => photo(m, i === 0 ? "On stage" : "", i === 0 ? "Larry Doherty" : "")) },
      { artistId: site.artistId, slug: "london", title: "London", date: "1980-01-01", publishedAt: now, listPosition: 1, photos: [photo(images.banner)] },
      { artistId: site.artistId, slug: "empty", title: "Empty", date: "1981-01-01", publishedAt: now, listPosition: 3, photos: [] },
    ]);
    const video = (ref: string, title: string, date = "") => ({ source: "youtube" as const, ref, title, description: `About ${title}`, captions: null, date });
    await db.insert(videoGalleries).values([
      { artistId: site.artistId, slug: "promos", title: "Promos", date: "1978-09-01", publishedAt: now, listPosition: 1, videos: [video("aaaaaaaaaaa", "Teenage Kicks", "1978-10-01"), video("bbbbbbbbbbb", "Jimmy Jimmy")] },
      { artistId: site.artistId, slug: "tv-appearances", title: "TV appearances", date: "1979-01-01", publishedAt: now, listPosition: 2, videos: [] },
    ]);

    const photos = await visit(site, "/photos");
    expect(photos).toContain('<h1 class="c-hero-banner__heading">Photos</h1>');
    expect(photos).toContain('<section class="c-photo-gallery-list c-photo-gallery-list--cards"');
    // Hand-set order; the empty gallery left out; no dates, just how many photos.
    expect([...photos.matchAll(/c-photo-gallery-list__title"><a href="\/photos\/([a-z]+)"/g)].map((m) => m[1])).toEqual(["london", "derry"]);
    expect(photos).toContain('<p class="c-photo-gallery-list__meta">5 photos</p>');
    // Photos 2 to 4 as small previews, then how many more.
    const derryCard = photos.slice(photos.indexOf("/photos/derry") - 3000, photos.indexOf("/photos/derry"));
    expect(derryCard).toMatch(/<div class="c-photo-gallery-list__previews" aria-hidden="true">(<img class="c-photo-gallery-list__preview"[^>]*>){3}<span class="c-photo-gallery-list__more">\+1<\/span><\/div>/);

    const derry = await visit(site, "/photos/derry");
    expect(derry).toContain('<p class="c-hero-banner__heading">Photos</p>');
    expect(derry).toContain('<header class="c-photo-gallery-header c-photo-gallery-header--meta-first"><p class="c-photo-gallery-header__meta">5 photos</p><h1>Derry</h1><p class="c-photo-gallery-header__description">Early days in Derry.</p></header>');
    expect(derry).toContain('<section class="c-photo-gallery c-photo-gallery--rows c-photo-gallery--captions-over"');
    // Each photo keeps its own shape in the rows.
    expect(derry).toMatch(/<li class="c-photo-gallery__item" style="--c-photo-gallery-ratio:[\d.]+">/);
    expect(derry).toContain('<figcaption>On stage<span class="c-photo-gallery__credit">Photo: Larry Doherty</span></figcaption>');
    expect(derry).toContain('<a class="c-breadcrumbs__link" href="/photos">Photos</a>');
    expect(derry).toContain('<p class="c-back-link"><a href="/photos">');
    // A gallery with nothing in it yet still has its page, saying so.
    expect(await visit(site, "/photos/empty")).toContain('<p class="c-photo-gallery__empty">No photos in this album yet.</p>');
    expect(await visit(site, "/videos/tv-appearances")).toContain('<p class="c-video-gallery__empty">No videos in this section yet.</p>');

    const videos = await visit(site, "/videos");
    expect(videos).toContain('<h1 class="c-hero-banner__heading">Videos</h1>');
    expect([...videos.matchAll(/c-video-gallery-list__title"><a href="\/videos\/([a-z-]+)"/g)].map((m) => m[1])).toEqual(["promos"]);
    expect(videos).toContain('<p class="c-video-gallery-list__meta">2 videos</p>');
    // With no cover chosen, the first video's still.
    expect(videos).toMatch(/<img class="c-video-gallery-list__cover" src="\/_video-thumbnail\/aaaaaaaaaaa"/);
    expect(videos).toMatch(/<div class="c-video-gallery-list__previews" aria-hidden="true"><img class="c-video-gallery-list__preview" src="\/_video-thumbnail\/bbbbbbbbbbb"/);

    const promos = await visit(site, "/videos/promos");
    expect(promos).toContain('<header class="c-video-gallery-header c-video-gallery-header--meta-first"><p class="c-video-gallery-header__meta">2 videos</p><h1>Promos</h1></header>');
    expect(promos).toContain('<section class="c-video-gallery c-video-gallery--posters"');
    expect(promos).toMatch(/<a class="c-video-gallery__poster" href="https:\/\/www.youtube.com\/watch\?v=aaaaaaaaaaa" data-video="0">/);
    expect(promos).toContain('<time dateTime="1978-10-01">1 October 1978</time>');
    expect(promos).toContain('<p class="c-video-gallery__description">About Teenage Kicks</p>');
    expect(promos).toContain('<p class="c-back-link"><a href="/videos">');
  });

  it("makes the Rocking Humdingers Club pages (#92): join and account buttons, the club's articles, each at its old address, and the old account addresses", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    for (const [title, tags, day] of [["Club news", "club", 2], ["Band news", "", 3]] as const) {
      const post = await createNewsPost(db, owner, site.artistId, { title });
      await saveNewsDraft(db, owner, site.artistId, post.id, { title, slug: "", summary: "", body: "Words", coverImage: "", tags, author: "Billy" });
      await givenPublishable(db, "news", site.artistId, post.id);
      await publishNewsPost(db, owner, site.artistId, post.id, { goLiveAt: new Date(Date.UTC(2026, 10, day, 12)), now });
    }

    const club = await visit(site, "/rocking-humdingers-club");
    expect(club).toContain('<h1 class="c-hero-banner__heading">Rocking Humdingers Club</h1>');
    expect(club).toContain('<a href="/rocking-humdingers-club/join" class="bc-button c-call-to-action__button">Join the club — it&#x27;s free</a><a href="/rocking-humdingers-club/join" class="c-call-to-action__second">Members: log in</a>');
    expect(club).toContain('<h2 class="c-news-list__heading">Club member articles</h2>');
    expect(club).toContain('href="/rocking-humdingers-club/club-news"');
    expect(club).not.toContain("Band news");

    const article = await visit(site, "/rocking-humdingers-club/club-news");
    expect(article).toContain('<p class="c-hero-banner__heading">Rocking Humdingers Club</p>');
    expect(article).toContain('<a class="c-breadcrumbs__link" href="/rocking-humdingers-club">Rocking Humdingers Club</a>');
    expect(article).toContain('<p class="c-back-link"><a href="/rocking-humdingers-club">');

    const join = await visit(site, "/rocking-humdingers-club/join");
    expect(join).toContain('<h1 class="c-hero-banner__heading">Rocking Humdingers Club</h1>');
    expect(join).toContain('<form class="c-fan-club__form" noValidate="" action="/_fans/sign-in" method="post">');
    const account = await visit(site, "/rocking-humdingers-club/account");
    expect(account).toContain('<a href="/rocking-humdingers-club/join">Sign in or join the fan club</a>');

    const sentTo = async (address: string) => {
      const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
      return "redirect" in resolved ? resolved.redirect : "refused" in resolved ? 404 : 200;
    };
    for (const old of ["login", "forgot-password", "reset-password", "verify"]) expect(await sentTo(`/rocking-humdingers-club/${old}`)).toBe("/rocking-humdingers-club/join");
    expect(await sentTo("/rocking-humdingers-club/account/presales")).toBe("/rocking-humdingers-club/account");
  });

  it("makes the Contact page (#92): the old questions, some only for some reasons, kept in the admin", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    const contact = await visit(site, "/contact");
    expect(contact).toContain('<h1 class="c-hero-banner__heading">Contact</h1>');
    expect(contact).toContain("<p class=\"c-enquiry-form__intro\">Choose what your message is about and we&#x27;ll make sure it reaches the right person.</p>");
    expect([...contact.matchAll(/<label for="[^"]+" class="c-enquiry-form__label">([^<]+)/g)].map((m) => m[1])).toEqual([
      "What&#x27;s it about?",
      "Your name",
      "Your email",
      "Organisation or publication",
      "Event date and place",
      "Your message",
    ]);
    expect(contact).toContain('<option value="" selected="">Choose a reason…</option>');
    expect(contact).toContain("&quot;Rocking Humdingers Club help&quot;:&quot;Problems joining, logging in or with presales.&quot;");
    expect(contact).toContain('<p class="c-enquiry-form__when">Only for Bookings &amp; live shows.</p>');
    expect(contact).toMatch(/<textarea[^>]*minLength="20" maxLength="5000"/);
    expect(contact).toContain('See our <a href="/privacy">privacy policy</a>.</p>');
    expect(contact).toContain('class="bc-button c-enquiry-form__button">Send message</button>');
  });

  it("makes the Press kit page (#92): downloads, press photos to click, press enquiries, kept out of search engines", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    const press = await visit(site, "/press-kit");
    expect(press).toContain('<h1 class="c-hero-banner__heading">Press kit</h1>');
    // No files or photos yet: the old page's words for that.
    expect(press).not.toContain("c-downloads");
    expect(press).toContain('<p class="c-press-photos__empty">Press material coming soon.</p>');
    expect(press).toContain("<h2>Press enquiries</h2>");
    expect(press).toContain('<a href="mailto:news@theundertones.com">news@theundertones.com</a>');
    expect(await loadPublishedPage(db, site.id, "/press-kit")).toMatchObject({ hideFromSearch: true });
    expect(await loadPublishedPage(db, site.id, "/contact")).toMatchObject({ hideFromSearch: false });
  });

  it("makes the Search, Terms of use and Page not found pages (#92)", async () => {
    const { owner, site, storage } = await givenUndertones();
    await buildUndertonesSite(db, owner, site.id, { storage });
    const search = await visit(site, "/search");
    expect(search).toContain('<h1 class="c-hero-banner__heading">Search</h1>');
    expect(search).toMatch(/class="c-site-search__label bc-visually-hidden">Search the site<\/label>/);
    expect(search).toContain('placeholder="Songs, shows, news…"');
    expect(await loadPublishedPage(db, site.id, "/search")).toMatchObject({ hideFromSearch: true });

    const terms = await visit(site, "/terms");
    expect(terms).toContain('<h1 class="c-hero-banner__heading">Terms of use</h1>');
    expect(terms).toContain("This page hasn&#x27;t been written yet.");

    const notFound = await visit(site, "/not-found");
    expect(notFound).toContain('<h1 class="c-hero-banner__heading">Page not found</h1>');
    expect(notFound).toContain("Sorry — that page doesn&#x27;t exist, or it has moved.");
    expect(notFound).toContain('<a href="/news">Latest news →</a>');
    expect(await loadPublishedPage(db, site.id, "/not-found")).toMatchObject({ hideFromSearch: true });
  });

  it("makes the News page (#89): the newest posts in columns on its first page, the rest in rows, each post at its old address", async () => {
    const { owner, site, storage } = await givenUndertones();
    const { images } = await buildUndertonesSite(db, owner, site.id, { storage });
    const publish = async (title: string, day: number, input: { coverImage?: string; tags?: string; author?: string } = {}) => {
      const post = await createNewsPost(db, owner, site.artistId, { title });
      await saveNewsDraft(db, owner, site.artistId, post.id, { title, slug: "", summary: `About ${title}`, body: `${title} body`, coverImage: "", tags: "", author: "", ...input });
      await givenPublishable(db, "news", site.artistId, post.id);
      await publishNewsPost(db, owner, site.artistId, post.id, { goLiveAt: new Date(Date.UTC(2026, 10, day, 12)), now });
      // Like the old site's posts moved across: live without a cover (they show Needs attention, #121).
      if (!input.coverImage) await db.update(newsPosts).set({ coverImage: null }).where(eq(newsPosts.id, post.id));
    };
    for (let day = 1; day <= 11; day++) await publish(`Post ${day}`, day, day === 9 ? { coverImage: images.banner, author: "Mickey" } : {});
    await publish("Not news", 12, { tags: "live review" });

    const first = await visit(site, "/news");
    expect(first).toContain('<h1 class="c-hero-banner__heading">News</h1>');
    expect(first).not.toContain("Not news");
    expect(first).toContain('<p class="bc-list-summary">Page 1 of 2 · 11 posts</p>');
    // Post 9's cover gives it a column of its own, on the left.
    expect(first).toMatch(/<div class="c-news-list__lead"><ul class="c-news-list__column"><li class="c-news-list__item"><article><p class="c-news-list__date"><time dateTime="2026-11-09">9 November 2026<\/time> · <span class="c-news-list__author">By Mickey<\/span><\/p><h2 class="c-news-list__title"><a href="\/news\/post-9">Post 9<\/a><\/h2><img class="c-news-list__cover"/);
    const titles = (html: string) => [...html.matchAll(/c-news-list__title"><a href="\/news\/[^"]+">([^<]+)/g)].map((m) => m[1]);
    expect(titles(first)).toHaveLength(10);
    expect(titles(await visit(site, "/news?page=2"))).toEqual(["Post 1"]);

    const post = await visit(site, "/news/post-9");
    expect(post).toMatch(/<header class="c-news-post-header c-news-post-header--byline-first"><p class="c-news-post-header__date">[\s\S]*9 November 2026[\s\S]*By Mickey[\s\S]*<h1>Post 9<\/h1>/);
    expect(post).toContain('<a class="c-breadcrumbs__link" href="/news">News</a>');
    expect(post).toContain('<p class="c-back-link"><a href="/news">');
    const sentTo = async (address: string) => {
      const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
      return "redirect" in resolved ? resolved.redirect : null;
    };
    expect(await sentTo("/articles/post-9")).toBe("/news/post-9");
    expect(await sentTo("/articles/not-news")).toBe("/tour-dates/reviews/not-news");
  });
});

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}
