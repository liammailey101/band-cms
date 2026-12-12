import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { pageNumberOutOfRange } from "../components/paging";
import { createRelease, publishRelease, type ReleaseDraftInput } from "../content/releases";
import { createSong, publishSong, type SongDraftInput } from "../content/songs";
import { addComponent, createDetailLayout, createPage, editablePage, publishPage, updateComponent, updatePageSettings } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  return { owner, artist, site };
}
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

async function publishSongWith(owner: Owner, artistId: string, input: Partial<SongDraftInput>) {
  const song = await createSong(db, owner, artistId, { title: "Song", slug: "", writers: "", notes: "", lyrics: "", ...input });
  await publishSong(db, owner, artistId, song.id);
  return song;
}

async function publishReleaseWith(owner: Owner, artistId: string, input: Partial<ReleaseDraftInput>) {
  const release = await createRelease(db, owner, artistId, {
    title: "Release",
    slug: "",
    type: "album",
    releaseDate: "1979-05-13",
    label: "",
    artwork: "",
    tracks: [],
    streamingLinks: {},
    buyLinks: "",
    smartLink: "",
    preSaveLink: "",
    story: "",
    credits: "",
    personnel: "",
    ...input,
  });
  await givenPublishable(db, "release", artistId, release.id);
  await publishRelease(db, owner, artistId, release.id);
  return release;
}

async function givenPageWith(owner: Owner, siteId: string, slug: string, type: string, settings: Record<string, string>) {
  const page = await createPage(db, owner, siteId, { title: slug, slug });
  await addComponent(db, owner, page.id, type);
  const [placed] = (await editablePage(db, owner, page.id)).draft.components;
  const form = new FormData();
  for (const [name, value] of Object.entries(settings)) form.set(name, value);
  await updateComponent(db, owner, page.id, placed.id, form);
  await publishPage(db, owner, page.id);
}

/** The Site's Song layout, at the Undertones' address for songs. */
async function givenSongLayout(owner: Owner, siteId: string) {
  const layout = await createDetailLayout(db, owner, siteId, "song");
  await updatePageSettings(db, owner, layout.id, { title: "Song", slug: "music/songs/{slug}", seoTitle: "", seoDescription: "" });
  await publishPage(db, owner, layout.id);
  return layout;
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return { status: 404 as const, html: "", title: "" };
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), basePath, pageNumber, detail, detailPatterns };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return { status: 404 as const, html: "", title: "" };
  return { status: 200 as const, title: resolved.page.title, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

describe("Songs on Sites", () => {
  it("list A to Z, paged, linking to each Song's page, with the list and the pages under one address as on the Undertones' site", async () => {
    const { owner, artist, site } = await givenArtistSite();
    for (const title of ["Jimmy Jimmy", "Here Comes the Summer", "My Perfect Cousin"]) await publishSongWith(owner, artist.id, { title, writers: "Damian O'Neill" });
    await givenSongLayout(owner, site.id);
    await givenPageWith(owner, site.id, "music/songs", "song-list", { heading: "Songs", pageSize: "2", showWriters: "on" });

    const first = (await visit(site, "/music/songs")).html;
    expect(first).toMatch(/Here Comes the Summer[\s\S]*Jimmy Jimmy/);
    expect(first).not.toContain("My Perfect Cousin");
    expect(first).toContain('<a href="/music/songs/jimmy-jimmy">Jimmy Jimmy</a>');
    expect(first).toContain('<span class="bc-visually-hidden">, written by </span>Damian O&#x27;Neill');
    expect((await visit(site, "/music/songs/page/2")).html).toContain("My Perfect Cousin");
    expect((await visit(site, "/music/songs/page/3")).status).toBe(404);
    expect((await visit(site, "/music/songs/jimmy-jimmy")).html).toContain("<h1>Jimmy Jimmy</h1>");
  });

  it("show a Song's page with its writers, notes, lyrics and the Releases it is on", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishSongWith(owner, artist.id, {
      title: "Teenage Kicks",
      writers: "John O'Neill",
      notes: "John Peel's favourite record.",
      lyrics: "Are teenage dreams so hard to beat?\nEvery time she walks down the street\n\nI wanna hold her",
    });
    await publishReleaseWith(owner, artist.id, { title: "Teenage Kicks EP", type: "ep", releaseDate: "1978-09-01", tracks: [{ title: "Teenage Kicks", length: "", lyrics: "" }] });
    await publishReleaseWith(owner, artist.id, { title: "Cherry Red Years", type: "compilation", releaseDate: "2003-01-01", tracks: [{ title: "teenage kicks (live)", length: "", lyrics: "" }] });
    await publishReleaseWith(owner, artist.id, { title: "Hypnotised", releaseDate: "1980-04-01", tracks: [{ title: "My Perfect Cousin", length: "", lyrics: "" }] });
    await givenSongLayout(owner, site.id);
    const releaseLayout = await createDetailLayout(db, owner, site.id, "release");
    await publishPage(db, owner, releaseLayout.id);

    const shown = await visit(site, "/music/songs/teenage-kicks");
    expect(shown.status).toBe(200);
    expect(shown.html).toContain("<h1>Teenage Kicks</h1>");
    expect(shown.html).toContain("Written by John O&#x27;Neill");
    expect(shown.html).toContain("John Peel&#x27;s favourite record.");
    expect(shown.html).toContain('<p class="c-song-lyrics__verse">Are teenage dreams so hard to beat?\nEvery time she walks down the street</p><p class="c-song-lyrics__verse">I wanna hold her</p>');
    expect(shown.html).toMatch(/<a href="\/releases\/teenage-kicks-ep">Teenage Kicks EP<\/a>[\s\S]*<a href="\/releases\/cherry-red-years">Cherry Red Years<\/a>/);
    expect(shown.html).not.toContain("Hypnotised");
    expect((await visit(site, "/music/songs/no-such-song")).status).toBe(404);
  });

  it("link Release tracks to their Songs, only where the Site has a Song layout", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishSongWith(owner, artist.id, { title: "Teenage Kicks" });
    await publishReleaseWith(owner, artist.id, {
      title: "Teenage Kicks EP",
      tracks: [
        { title: "Teenage Kicks (Live)", length: "", lyrics: "" },
        { title: "True Confessions", length: "", lyrics: "" },
      ],
    });
    const releaseLayout = await createDetailLayout(db, owner, site.id, "release");
    await publishPage(db, owner, releaseLayout.id);

    const unlinked = (await visit(site, "/releases/teenage-kicks-ep")).html;
    expect(unlinked).toContain('<span class="c-release-tracklist__title">Teenage Kicks (Live)</span>');

    await givenSongLayout(owner, site.id);
    const linked = (await visit(site, "/releases/teenage-kicks-ep")).html;
    expect(linked).toContain('<span class="c-release-tracklist__title"><a href="/music/songs/teenage-kicks">Teenage Kicks (Live)</a></span>');
    expect(linked).toContain('<span class="c-release-tracklist__title">True Confessions</span>');
  });

  it("give a title two Songs share to the first by URL name, on tracklists and in what each Song is on", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishSongWith(owner, artist.id, { title: "Teenage Kicks", slug: "teenage-kicks" });
    await publishSongWith(owner, artist.id, { title: "Teenage Kicks!", slug: "teenage-kicks-cover" });
    await publishReleaseWith(owner, artist.id, { title: "Teenage Kicks EP", tracks: [{ title: "Teenage Kicks", length: "", lyrics: "" }] });
    await givenSongLayout(owner, site.id);
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "release")).id);

    expect((await visit(site, "/releases/teenage-kicks-ep")).html).toContain('<a href="/music/songs/teenage-kicks">Teenage Kicks</a>');
    expect((await visit(site, "/music/songs/teenage-kicks")).html).toContain("Teenage Kicks EP");
    expect((await visit(site, "/music/songs/teenage-kicks-cover")).html).not.toContain("Teenage Kicks EP");
  });

  it("refuse dates in a Song layout's address, as Songs have none", async () => {
    const { owner, site } = await givenArtistSite();
    const layout = await createDetailLayout(db, owner, site.id, "song");
    expect((await editablePage(db, owner, layout.id)).draft.path).toBe("/songs/{slug}");
    await expect(updatePageSettings(db, owner, layout.id, { title: "Song", slug: "songs/{year}/{slug}", seoTitle: "", seoDescription: "" })).rejects.toMatchObject({ code: "pattern-invalid" });
  });
});
