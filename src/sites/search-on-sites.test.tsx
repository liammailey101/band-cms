import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { pageNumberOutOfRange } from "../components/paging";
import { PageView } from "../components/page-view";
import { gigs, newsPosts, songs } from "../db/schema";
import { addComponent, createDetailLayout, createPage, publishPage, updateComponent, updatePageSettings } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenSearchSite(settings: Record<string, string>) {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  const page = await createPage(db, owner, site.id, { title: "Search", slug: "search" });
  const id = await addComponent(db, owner, page.id, "site-search");
  const form = new FormData();
  for (const [k, v] of Object.entries({ heading: "", pageSize: "10", aboutPage: "", ...settings })) form.set(k, v);
  await updateComponent(db, owner, page.id, id, form);
  await publishPage(db, owner, page.id);
  return { owner, artist, site };
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns } = resolved;
  const context: ComponentContext = {
    db,
    artistId: site.artistId,
    siteId: site.id,
    now,
    query: new URLSearchParams(search),
    basePath,
    pageNumber,
    detail,
    detailPatterns,
    taggedDetailPatterns,
  };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return null;
  return renderToStaticMarkup(<PageView page={resolved.page} data={data} />);
}

describe("Site search on Sites", () => {
  it("links each result to its address on this Site, leaving out Content this Site has no Detail layout for", async () => {
    const { owner, artist, site } = await givenSearchSite({});
    const gigLayout = await createDetailLayout(db, owner, site.id, "gig");
    await updatePageSettings(db, owner, gigLayout.id, { title: "Gig", slug: "live/{year}/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, gigLayout.id);
    await db.insert(gigs).values({ artistId: artist.id, slug: "guildhall", date: "1979-05-05", venue: "Guildhall", city: "Derry", publishedAt: now });
    await db.insert(newsPosts).values({ artistId: artist.id, slug: "derry", title: "Derry news", publishedAt: new Date("2026-01-01T12:00:00Z") });

    const html = (await visit(site, "/search?q=derry"))!;
    expect(html).toContain('<form role="search" aria-label="Site search" class="c-site-search__form" action="/search" method="get">');
    expect(html).toContain('value="derry"');
    expect(html).toContain("1 result for “derry”.");
    expect(html).toContain('<h2 class="c-site-search__title"><a href="/live/1979/guildhall">Guildhall, Derry</a></h2>');
    expect(html).toContain('Gig · <time dateTime="1979-05-05">Saturday 5 May 1979</time>');
    expect(html).not.toContain("Derry news");
  });

  it("links a Song to its page, with no date", async () => {
    const { owner, artist, site } = await givenSearchSite({});
    const songLayout = await createDetailLayout(db, owner, site.id, "song");
    await publishPage(db, owner, songLayout.id);
    await db.insert(songs).values({ artistId: artist.id, slug: "jimmy-jimmy", title: "Jimmy Jimmy", lyrics: "Walking down the Derry road", publishedAt: now });

    const html = (await visit(site, "/search?q=derry"))!;
    expect(html).toContain('<a href="/songs/jimmy-jimmy">Jimmy Jimmy</a>');
    expect(html).not.toContain("<time");
  });

  it("links a News post with a tag of its own Detail layout to that layout's address", async () => {
    const { owner, artist, site } = await givenSearchSite({});
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "news")).id);
    const reviews = await createDetailLayout(db, owner, site.id, "news", { tag: "live review" });
    await updatePageSettings(db, owner, reviews.id, { title: "Review", slug: "tour-dates/reviews/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, reviews.id);
    const published = new Date("2026-01-01T12:00:00Z");
    await db.insert(newsPosts).values([
      { artistId: artist.id, slug: "derry-review", title: "Derry review", tags: ["live review"], publishedAt: published },
      { artistId: artist.id, slug: "derry-news", title: "Derry news", publishedAt: published },
    ]);

    const html = (await visit(site, "/search?q=derry"))!;
    expect(html).toContain('<a href="/tour-dates/reviews/derry-review">Derry review</a>');
    expect(html).toContain('<a href="/news/derry-news">Derry news</a>');
  });

  it("searches News on a Site with only a tag's layout, listing just the posts that have an address there", async () => {
    const { owner, artist, site } = await givenSearchSite({});
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "news", { tag: "live review" })).id);
    const published = new Date("2026-01-01T12:00:00Z");
    await db.insert(newsPosts).values([
      { artistId: artist.id, slug: "derry-review", title: "Derry review", tags: ["live review"], publishedAt: published },
      { artistId: artist.id, slug: "derry-news", title: "Derry news", publishedAt: published },
    ]);
    const html = (await visit(site, "/search?q=derry"))!;
    expect(html).toContain('<a href="/news/live-review/derry-review">Derry review</a>');
    expect(html).not.toContain("Derry news");
  });

  it("can group results by kind, each group named as the Designer says, a News tag making a group of its own", async () => {
    const { owner, artist, site } = await givenSearchSite({
      layout: "groups",
      pageSize: "10",
      groupNames: "news | News\nlive review | Live reviews\ngig | Shows",
      label: "Search the site",
      hideLabel: "on",
      placeholder: "Songs, shows, news…",
      emptyText: "Nothing found for “{query}”. Try fewer or different words.",
    });
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "news")).id);
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "gig")).id);
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "song")).id);
    const published = new Date("2026-01-01T12:00:00Z");
    await db.insert(newsPosts).values([
      { artistId: artist.id, slug: "derry-review", title: "Derry review", tags: ["live review"], publishedAt: published },
      { artistId: artist.id, slug: "derry-news", title: "Derry news", publishedAt: published },
    ]);
    await db.insert(gigs).values(
      Array.from({ length: 12 }, (_, i) => ({ artistId: artist.id, slug: `derry-${i}`, date: `1980-01-${String(i + 1).padStart(2, "0")}`, venue: "Guildhall", city: "Derry", publishedAt: now })),
    );
    await db.insert(songs).values({ artistId: artist.id, slug: "jimmy-jimmy", title: "Jimmy Jimmy", lyrics: "Walking down the Derry road", publishedAt: now });

    const html = (await visit(site, "/search?q=derry"))!;
    expect(html).toContain('<label for="');
    expect(html).toMatch(/<label for="[^"]+" class="c-site-search__label bc-visually-hidden">Search the site<\/label>/);
    expect(html).toContain('placeholder="Songs, shows, news…"');
    // The count is of the results shown: each group stops at the page size.
    expect(html).toContain("13 results for “derry”.");
    // Groups in the Designer's order, then the rest by kind; each group up to the page size, and no pages.
    expect([...html.matchAll(/<h2 class="c-site-search__group-heading">([^<]+)<\/h2>/g)].map((m) => m[1])).toEqual(["News", "Live reviews", "Shows", "Song"]);
    expect(html.match(/<a href="\/gigs\/[^"]+">/g)).toHaveLength(10);
    expect(html).toContain('<h3 class="c-site-search__title"><a href="/news/derry-review">Derry review</a></h3>');
    // The group says what kind they are, so each result doesn't.
    expect(html).not.toContain('<p class="c-site-search__meta">Gig');
    expect(html).not.toContain("c-pager");
    expect(await visit(site, "/search?q=zzzz")).toContain("Nothing found for “zzzz”. Try fewer or different words.");
    // A visitor's words are shown as typed.
    expect(await visit(site, "/search?q=%24%26x")).toContain("Nothing found for “$&amp;x”.");
  });

  it("links Content with no Detail layout to the Page the Designer names for it, such as shows to the tour dates", async () => {
    const { artist, site } = await givenSearchSite({ listPages: "gig | /tour-dates" });
    await db.insert(gigs).values({ artistId: artist.id, slug: "guildhall", date: "1979-05-05", venue: "Guildhall", city: "Derry", publishedAt: now });
    expect(await visit(site, "/search?q=derry")).toContain('<a href="/tour-dates">Guildhall, Derry</a>');
  });

  it("shows just the form before a search, and says when nothing matches", async () => {
    const { site } = await givenSearchSite({});
    const empty = (await visit(site, "/search"))!;
    expect(empty).toContain('name="q" value=""');
    expect(empty).not.toContain("c-site-search__summary");
    expect(await visit(site, "/search?q=zzzz")).toContain("No results for “zzzz”.");
  });

  it("pages its results, keeping the search on page links, and finds no page past the last", async () => {
    const { owner, artist, site } = await givenSearchSite({});
    await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, "gig")).id);
    await db.insert(gigs).values(
      Array.from({ length: 25 }, (_, i) => ({ artistId: artist.id, slug: `ulster-${i}`, date: `1980-01-${String(i + 1).padStart(2, "0")}`, venue: "Ulster Hall", publishedAt: now })),
    );
    const second = (await visit(site, "/search/page/2?q=ulster"))!;
    expect(second).toContain("25 results for “ulster”, page 2 of 3.");
    expect(second).toContain('href="/search/page/3?q=ulster"');
    expect(second.match(/c-site-search__result"/g)).toHaveLength(10);
    expect(await visit(site, "/search/page/4?q=ulster")).toBeNull();
  });

  it("puts the Artist first, linking to the about Page, when its name or Line-up matches", async () => {
    const { site } = await givenSearchSite({ aboutPage: "/about" });
    const html = (await visit(site, "/search?q=undertones"))!;
    expect(html).toContain('<p class="c-site-search__artist"><a href="/about">About The Undertones</a></p>');
    expect(html).toContain("No news, gigs, releases or galleries for “undertones”.");
  });
});
