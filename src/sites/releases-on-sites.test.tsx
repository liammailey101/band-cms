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
import { addComponent, createDetailLayout, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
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

const releaseForm = (input: Partial<ReleaseDraftInput>): ReleaseDraftInput => ({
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

async function publishReleaseWith(owner: Owner, artistId: string, input: Partial<ReleaseDraftInput>) {
  const release = await createRelease(db, owner, artistId, releaseForm(input));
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

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return { status: 404 as const, html: "" };
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), basePath, pageNumber, detail, detailPatterns };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return { status: 404 as const, html: "" };
  return { status: 200 as const, title: resolved.page.title, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

describe("releases on Sites", () => {
  it("show a discography grid grouped by kind, one kind only, or filtered by visitors", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishReleaseWith(owner, artist.id, { title: "Hypnotised", releaseDate: "1980-04-01" });
    await publishReleaseWith(owner, artist.id, { title: "Teenage Kicks", type: "single", releaseDate: "1978-09-01" });
    await publishReleaseWith(owner, artist.id, { title: "The Undertones", releaseDate: "1979-05-13" });
    await givenPageWith(owner, site.id, "music", "release-discography", { heading: "Discography", type: "", groupByType: "on" });
    await givenPageWith(owner, site.id, "singles", "release-discography", { heading: "", type: "single" });
    await givenPageWith(owner, site.id, "all", "release-discography", { heading: "", type: "", showTypeFilter: "on" });

    const grouped = (await visit(site, "/music")).html;
    expect(grouped).toMatch(/<h3[^>]*>Albums<\/h3>[\s\S]*Hypnotised[\s\S]*The Undertones[\s\S]*<h3[^>]*>Singles<\/h3>[\s\S]*Teenage Kicks/);
    expect(grouped).toContain('<time dateTime="1980-04-01">1980</time>');

    const singles = (await visit(site, "/singles")).html;
    expect(singles).toContain("Teenage Kicks");
    expect(singles).not.toContain("Hypnotised");

    const filtered = (await visit(site, "/all?type=single")).html;
    expect(filtered).toContain('href="/all?type=single" aria-current="page"');
    expect(filtered).toContain("Teenage Kicks");
    expect(filtered).not.toContain("Hypnotised");
    expect((await visit(site, "/all?type=nonsense")).html).toContain("Hypnotised");
  });

  it("send Listen to the smart link where set, else the first streaming service; Pre-save before release day", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishReleaseWith(owner, artist.id, {
      title: "Hypnotised",
      releaseDate: "1980-04-01",
      streamingLinks: { spotify: "https://spotify.example/h", bandcamp: "https://bandcamp.example/h" },
      smartLink: "https://smart.example/h",
      buyLinks: "Vinyl | https://shop.example/h",
    });
    await givenPageWith(owner, site.id, "latest", "release-latest", { heading: "Out now", showArtwork: "on" });
    await givenPageWith(owner, site.id, "listen", "release-links", { heading: "Listen", showBuyLinks: "on" });
    await givenPageWith(owner, site.id, "soon", "release-latest", { heading: "", includeUpcoming: "on" });

    const latest = (await visit(site, "/latest")).html;
    expect(latest).toContain('href="https://smart.example/h" ping="/_count/listen-click">Listen<span class="bc-visually-hidden"> to Hypnotised</span>');

    const links = (await visit(site, "/listen")).html;
    expect(links).toContain('class="bc-button c-release-links__main" href="https://smart.example/h"');
    expect(links).not.toContain("c-release-links__services");
    expect(links).toContain('<a href="https://shop.example/h">Vinyl</a>');

    expect((await visit(site, "/soon")).html).toContain("Hypnotised");
    await publishReleaseWith(owner, artist.id, {
      title: "New Album",
      releaseDate: "2027-03-01",
      streamingLinks: { "apple-music": "https://apple.example/n" },
      preSaveLink: "https://presave.example/n",
    });
    const soon = (await visit(site, "/soon")).html;
    expect(soon).toContain('href="https://presave.example/n">Pre-save');
    expect(soon).toContain('Out <time dateTime="2027-03-01">');
  });

  it("show a Release through its Detail layout with artwork, tracklist, lyrics, story, credits and links", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishReleaseWith(owner, artist.id, {
      title: "The Undertones",
      label: "Sire",
      tracks: [
        { title: "Family Entertainment", length: "2:31", lyrics: "" },
        { title: "Teenage Kicks", length: "2:27", lyrics: "Are teenage dreams so hard to beat?" },
      ],
      streamingLinks: { spotify: "https://spotify.example/u" },
      story: "# Recording\n\nRecorded at Eden Studios.",
      credits: "Produced by Roger Bechirian.",
      personnel: "Feargal Sharkey | vocals",
    });
    const layout = await createDetailLayout(db, owner, site.id, "release");
    await publishPage(db, owner, layout.id);
    await givenPageWith(owner, site.id, "music", "release-discography", { heading: "", type: "", groupByType: "" });

    expect((await visit(site, "/music")).html).toContain('href="/releases/the-undertones"');
    const page = await visit(site, "/releases/the-undertones");
    expect(page.status).toBe(200);
    expect(page.title).toBe("The Undertones");
    const { html } = page;
    expect(html).toContain("<h1>The Undertones</h1>");
    expect(html).toContain("Sire");
    expect(html).toMatch(/Family Entertainment[\s\S]*Teenage Kicks/);
    expect(html).toContain("<summary>Lyrics<span class=\"bc-visually-hidden\"> for Teenage Kicks</span></summary>");
    expect(html).toContain("<h2>Recording</h2>");
    expect(html).toContain("<dt>Feargal Sharkey</dt><dd>vocals</dd>");
    expect(html).toContain('href="https://spotify.example/u"');
    expect((await visit(site, "/releases/nothing")).status).toBe(404);
  });
});
