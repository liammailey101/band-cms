import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { pageNumberOutOfRange } from "../components/paging";
import { createNewsPost, publishNewsPost, saveNewsDraft } from "../content/news";
import {
  addComponent,
  createDetailLayout,
  createPage,
  createPreviewLink,
  editablePage,
  listSitePages,
  publishPage,
  updateComponent,
  updatePageSettings,
} from "../page-builder/page-builder";
import { resolveSitePath, type ResolvedPath } from "./resolve-path";
import { redirectsForDesign, saveSiteRedirects } from "./site-redirects";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistWithTwoSites() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const main = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  const tour = { ...(await createSite(db, workspace.id, artist.id, { name: "Tour", subdomain: "undertones-tour" })), artistId: artist.id };
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  const otherSite = { ...(await createSite(db, workspace.id, other.id, { name: "Ash", subdomain: "ash" })), artistId: other.id };
  return { owner, artist, main, tour, other, otherSite };
}

type Actor = Awaited<ReturnType<typeof givenArtistWithTwoSites>>["owner"];

async function publishPost(actor: Actor, artistId: string, title: string, publishedAt: Date, tags = "", author = "") {
  const post = await createNewsPost(db, actor, artistId, { title });
  await saveNewsDraft(db, actor, artistId, post.id, { title, slug: "", summary: `About ${title}`, body: `${title} body`, coverImage: "", tags, author });
  await givenPublishable(db, "news", artistId, post.id);
  await publishNewsPost(db, actor, artistId, post.id, { goLiveAt: publishedAt, now });
  return post;
}

async function givenNewsPage(actor: Actor, siteId: string, settings: Record<string, string>) {
  const page = await createPage(db, actor, siteId, { title: "News", slug: "news" });
  await addComponent(db, actor, page.id, "news-list");
  const [list] = (await editablePage(db, actor, page.id)).draft.components;
  const form = new FormData();
  for (const [name, value] of Object.entries({ heading: "", pageSize: "10", tag: "", layout: "list", ...settings })) form.set(name, value);
  await updateComponent(db, actor, page.id, list.id, form);
  await publishPage(db, actor, page.id);
  return page;
}

/** Resolve an address and render what it shows, as the Site page does. */
async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const segments = path.split("/").filter(Boolean);
  const resolved = await resolveSitePath(db, site, segments, now);
  if ("refused" in resolved) return { status: 404 as const, resolved };
  if ("redirect" in resolved) return { status: 308 as const, resolved };
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), ...pick(resolved) };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(resolved.pageNumber, data)) return { status: 404 as const, resolved };
  return { status: 200 as const, resolved, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} hooks={resolved.hooks} />) };
}

function pick({ basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns, hooks, page }: ResolvedPath) {
  return { basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns, shown: { address: hooks.page, title: page.title } };
}

const day = (n: number) => new Date(now.getTime() - n * 24 * 3600_000);

describe("news on Sites", () => {
  it("shows an Artist's live posts on every one of its Sites that lists news, and never another Artist's", async () => {
    const { owner, artist, main, tour, other } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Album out now", day(1));
    await publishPost(owner, other.id, "Ash news", day(1));
    await givenNewsPage(owner, main.id, {});
    await givenNewsPage(owner, tour.id, { layout: "headlines" });

    for (const site of [main, tour]) {
      const { html } = await visit(site, "/news");
      expect(html).toContain("Album out now");
      expect(html).not.toContain("Ash news");
    }
  });

  it("pages a list at stable addresses, and finds nothing past its last page", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    for (let i = 1; i <= 5; i++) await publishPost(owner, artist.id, `Post ${i}`, day(i));
    await givenNewsPage(owner, main.id, { pageSize: "2" });

    const first = await visit(main, "/news");
    expect(first.html).toContain("Post 1");
    expect(first.html).toContain("Post 2");
    expect(first.html).not.toContain("Post 3");
    expect(first.html).toContain('href="/news/page/2"');

    const third = await visit(main, "/news/page/3");
    expect(third.html).toContain("Post 5");
    expect(third.html).toContain('aria-current="page"');
    expect(third.html).toContain('href="/news/page/2" rel="prev"');

    expect((await visit(main, "/news/page/4")).status).toBe(404);
    expect((await visit(main, "/news/page/1")).status).toBe(404);
  });

  it("pages a list by its own query name when set to, keeping an old site's addresses", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    for (let i = 1; i <= 5; i++) await publishPost(owner, artist.id, `Post ${i}`, day(i));
    await givenNewsPage(owner, main.id, { pageSize: "2", pageParam: "page", anchor: "latest" });

    const first = await visit(main, "/news");
    expect(first.html).toContain('<section class="c-news-list c-news-list--list" aria-label="News" id="latest">');
    expect(first.html).toContain('href="/news?page=2#latest"');
    const third = await visit(main, "/news?page=3");
    expect(third.html).toContain("Post 5");
    expect(third.html).toContain('href="/news?page=2#latest" rel="prev"');
    expect((await visit(main, "/news?page=1")).html).toContain("Post 1");
    expect((await visit(main, "/news?page=4")).status).toBe(404);
    // Its pages have one address each.
    expect((await visit(main, "/news/page/2")).status).toBe(404);
  });

  it("shows a list's page count above it and its page links below when set to, as the old Undertones lists did", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    for (let i = 1; i <= 5; i++) await publishPost(owner, artist.id, `Post ${i}`, day(i));
    await givenNewsPage(owner, main.id, { pageSize: "2", pageParam: "reviews", anchor: "live-reviews", showSummary: "on", noun: "articles" });

    const { html } = await visit(main, "/news?reviews=2");
    expect(html).toMatch(/<p class="bc-list-summary">Page 2 of 3 · 5 articles<\/p><ul class="c-news-list__items">[\s\S]*<nav class="bc-pager"/);
  });

  it("leads a list's first page with its newest posts in columns, then lists the rest of that page, as the old Undertones news page did", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    for (let i = 1; i <= 7; i++) await publishPost(owner, artist.id, `Post ${i}`, day(i));
    await givenNewsPage(owner, main.id, { pageSize: "4", leadingPosts: "3", pageParam: "page" });

    const first = (await visit(main, "/news")).html!;
    expect(first).toMatch(/<div class="c-news-list__lead"><ul class="c-news-list__column">[\s\S]*Post 1[\s\S]*Post 2[\s\S]*Post 3[\s\S]*<\/div><ul class="c-news-list__items">[\s\S]*Post 4[\s\S]*<\/ul>/);
    const titles = (html: string) => [...html.matchAll(/c-news-list__title">(Post \d)/g)].map((m) => m[1]);
    expect(titles(first)).toEqual(["Post 1", "Post 2", "Post 3", "Post 4"]);
    // Later pages carry on where the first stopped, with no leading columns.
    const second = (await visit(main, "/news?page=2")).html!;
    expect(second).not.toContain("c-news-list__lead");
    expect(titles(second)).toEqual(["Post 5", "Post 6", "Post 7"]);
  });

  it("says what the Designer chose, or shows nothing, when a list has no posts", async () => {
    const { owner, main, tour } = await givenArtistWithTwoSites();
    await givenNewsPage(owner, main.id, { emptyText: "No news posted yet." });
    expect((await visit(main, "/news")).html).toContain('<p class="c-news-list__empty">No news posted yet.</p>');
    await givenNewsPage(owner, tour.id, { heading: "Live reviews", hideWhenEmpty: "on" });
    expect((await visit(tour, "/news")).html).not.toContain("c-news-list");
  });

  it("shows breadcrumbs from Home through the Pages above, and a Back link to the nearest one, as the old Undertones pages did", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Live at the Ulster Hall", day(1), "live review");
    const section = await createPage(db, owner, main.id, { title: "Tour dates", slug: "tour-dates" });
    await addComponent(db, owner, section.id, "breadcrumbs");
    await publishPage(db, owner, section.id);
    const layout = await createDetailLayout(db, owner, main.id, "news", { tag: "live review" });
    await updatePageSettings(db, owner, layout.id, { title: "Live review", slug: "tour-dates/reviews/{slug}", seoTitle: "", seoDescription: "" });
    await addComponent(db, owner, layout.id, "breadcrumbs");
    await addComponent(db, owner, layout.id, "back-link");
    await publishPage(db, owner, layout.id);

    const review = (await visit(main, "/tour-dates/reviews/live-at-the-ulster-hall")).html;
    expect(review).toContain(
      '<nav class="c-breadcrumbs" aria-label="Breadcrumb"><ol class="c-breadcrumbs__trail">' +
        '<li class="c-breadcrumbs__item"><a class="c-breadcrumbs__link" href="/">Home</a></li>' +
        '<li class="c-breadcrumbs__item"><a class="c-breadcrumbs__link" href="/tour-dates">Tour dates</a></li>' +
        '<li class="c-breadcrumbs__item"><span class="c-breadcrumbs__current" aria-current="page">Live at the Ulster Hall</span></li></ol>' +
        '<a class="c-breadcrumbs__back" href="/tour-dates"><span aria-hidden="true">← </span>Back</a></nav>',
    );
    expect(review).toContain('<p class="c-back-link"><a href="/tour-dates"><span aria-hidden="true">← </span>Back</a></p>');

    // A preview of the layout's Draft shows where its items will be, ending with the layout's name.
    const preview = (await visit(main, `/_preview/${await createPreviewLink(db, owner, layout.id, { now: day(1) })}`)).html;
    expect(preview).toContain('<a class="c-breadcrumbs__link" href="/tour-dates">Tour dates</a>');
    expect(preview).toContain('<span class="c-breadcrumbs__current" aria-current="page">Live review</span>');

    const top = (await visit(main, "/tour-dates")).html;
    expect(top).toContain('<li class="c-breadcrumbs__item"><span class="c-breadcrumbs__current" aria-current="page">Tour dates</span></li></ol></nav>');
    expect(top).not.toContain("c-breadcrumbs__back");
  });

  it("filters a list to one tag", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Tour dates", day(1), "Tour");
    await publishPost(owner, artist.id, "Studio diary", day(2), "studio");
    await givenNewsPage(owner, main.id, { tag: "TOUR" });

    const { html } = await visit(main, "/news");
    expect(html).toContain("Tour dates");
    expect(html).not.toContain("Studio diary");
  });

  it("shows each post through the Site's news Detail layout, at the address its URL pattern gives", async () => {
    const { owner, artist, main, tour } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Album out now", new Date("2026-07-01T23:30:00Z"));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    await givenNewsPage(owner, main.id, {});

    // Not live until the layout is published; the layout's own address never shows.
    expect((await visit(main, "/news/album-out-now")).status).toBe(404);
    await updatePageSettings(db, owner, layout.id, { title: "News post", slug: "news/{year}/{month}/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, layout.id);
    expect((await visit(main, "/news/{year}/{month}/{slug}")).status).toBe(404);

    const shown = await visit(main, "/news/2026/07/album-out-now");
    expect(shown.status).toBe(200);
    expect(shown.resolved).toMatchObject({ page: { title: "Album out now", seoDescription: "About Album out now" } });
    expect(shown.html).toContain("<h1>Album out now</h1>");
    expect(shown.html).toContain('<time dateTime="2026-07-02">2 July 2026</time>');
    expect(shown.html).toContain("Album out now body");
    expect((await visit(main, "/news/2026/06/album-out-now")).status).toBe(404);
    expect((await visit(main, "/news/2026/07/no-such-post")).status).toBe(404);

    // Lists link to it; a Site without a news layout lists titles alone.
    expect((await visit(main, "/news")).html).toContain('href="/news/2026/07/album-out-now"');
    await givenNewsPage(owner, tour.id, {});
    expect((await visit(tour, "/news")).html).not.toContain("<a href");
  });

  it("shows a post's author after its date, as By and the name, in lists and on the post, unless set not to", async () => {
    const { owner, artist, main, tour } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Derry review", new Date("2026-07-01T12:00:00Z"), "", "Jane Doe");
    await publishPost(owner, artist.id, "Album out now", new Date("2026-07-02T12:00:00Z"));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    await publishPage(db, owner, layout.id);
    await givenNewsPage(owner, main.id, { showAuthor: "on" });

    const list = (await visit(main, "/news")).html;
    expect(list).toContain('<p class="c-news-list__date"><time dateTime="2026-07-01">1 July 2026</time> · <span class="c-news-list__author">By Jane Doe</span></p>');
    expect(list).toContain('<p class="c-news-list__date"><time dateTime="2026-07-02">2 July 2026</time></p>');
    expect((await visit(main, "/news/derry-review")).html).toContain('<span class="c-news-post-header__author">By Jane Doe</span>');

    await givenNewsPage(owner, tour.id, { showAuthor: "" });
    expect((await visit(tour, "/news")).html).not.toContain("Jane Doe");
  });

  it("leads a Hero banner with the latest or a picked post, which a news strip on the Page leaves out but shows first on phones", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    const posts = [];
    for (let i = 1; i <= 5; i++) posts.push(await publishPost(owner, artist.id, `Post ${i}`, day(10 - i)));
    const page = await createPage(db, owner, main.id, { title: "Home", slug: "home" });
    const place = async (type: string, settings: Record<string, string>) => {
      await addComponent(db, owner, page.id, type);
      const placed = (await editablePage(db, owner, page.id)).draft.components.at(-1)!;
      const form = new FormData();
      for (const [name, value] of Object.entries(settings)) form.set(name, value);
      await updateComponent(db, owner, page.id, placed.id, form);
      return placed.id;
    };
    const hero = await place("hero-banner", { heading: "The Undertones", headingLevel: "1", height: "medium", effect: "none", featureNews: "on", featuredPost: "" });
    await place("news-latest", { heading: "News", count: "5", tag: "", leaveOut: "", moreLink: "", moreLabel: "", layout: "boxes", leaveOutFeatured: "on" });
    await publishPage(db, owner, page.id);

    const html = (await visit(main, "/home")).html!;
    expect(html).toContain('<h2 class="c-hero-banner__featured-title">Post 5</h2>');
    expect(html).toMatch(/<ul class="c-news-latest__column c-news-latest__column--featured"><li class="c-news-latest__item"><article><p class="c-news-latest__date"><time[^>]*>\d+ \w{3} \d{4}<\/time><\/p><h3 class="c-news-latest__title">Post 5<\/h3>/);
    expect(html.match(/>Post 5</g)).toHaveLength(2);
    // Four short text-only posts: one a column lines up best, so three show. With the featured, phones show three boxes in all.
    expect(html.match(/c-news-latest__item--wide-only/g)).toHaveLength(1);
    expect(html).not.toContain("Post 1");

    // A picked post leads instead, and the strip leaves that one out.
    const form = new FormData();
    for (const [name, value] of Object.entries({ heading: "The Undertones", headingLevel: "1", height: "medium", effect: "none", featureNews: "on", featuredPost: posts[1].id })) form.set(name, value);
    await updateComponent(db, owner, page.id, hero, form);
    await publishPage(db, owner, page.id);
    const picked = (await visit(main, "/home")).html!;
    expect(picked).toContain('<h2 class="c-hero-banner__featured-title">Post 2</h2>');
    expect(picked.match(/>Post 2</g)).toHaveLength(2);
    expect(picked.match(/>Post 5</g)).toHaveLength(1);
  });

  it("keeps scheduled posts off Sites until their time", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Not yet", new Date(now.getTime() + 3600_000));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    await publishPage(db, owner, layout.id);
    await givenNewsPage(owner, main.id, {});

    expect((await visit(main, "/news")).html).not.toContain("Not yet");
    expect((await visit(main, "/news/not-yet")).status).toBe(404);
  });

  it("names each address's Page, section and item type, so customer CSS can style one Page or section", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Album out now", new Date("2026-07-01T23:30:00Z"));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    await updatePageSettings(db, owner, layout.id, { title: "News post", slug: "news/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, layout.id);
    await givenNewsPage(owner, main.id, {});
    const reviews = await createPage(db, owner, main.id, { title: "Reviews", slug: "tour-dates/reviews" });
    await publishPage(db, owner, reviews.id);

    const hooksAt = async (address: string) => {
      const shown = await visit(main, address);
      return shown.status === 200 ? shown.resolved.hooks : null;
    };
    expect(await hooksAt("/")).toEqual({ page: "/", section: "", item: null });
    expect(await hooksAt("/tour-dates/reviews")).toEqual({ page: "/tour-dates/reviews", section: "tour-dates", item: null });
    expect(await hooksAt("/news/album-out-now")).toEqual({ page: "/news/album-out-now", section: "news", item: "news" });
    expect(await hooksAt("/privacy")).toEqual({ page: "/privacy", section: "privacy", item: null });

    // Previews name the Page they preview, so Designers see its section's look; a Detail layout's address is its URL pattern.
    expect(await hooksAt(`/_preview/${await createPreviewLink(db, owner, reviews.id, { now: day(1) })}`)).toEqual({ page: "/tour-dates/reviews", section: "tour-dates", item: null });
    expect(await hooksAt(`/_preview/${await createPreviewLink(db, owner, layout.id, { now: day(1) })}`)).toEqual({ page: "/news/{slug}", section: "news", item: "news" });
    // A Draft that moves the Page previews at its new address.
    await updatePageSettings(db, owner, reviews.id, { title: "Reviews", slug: "press/reviews", seoTitle: "", seoDescription: "" });
    expect(await hooksAt(`/_preview/${await createPreviewLink(db, owner, reviews.id, { now: day(1) })}`)).toEqual({ page: "/press/reviews", section: "press", item: null });

    // The hooks wrap the whole Page, Site frame included.
    expect((await visit(main, "/tour-dates/reviews")).html).toMatch(/^<div class="bc-page" data-page="\/tour-dates\/reviews" data-section="tour-dates"><a class="bc-skip-link"/);
    expect((await visit(main, "/news/album-out-now")).html).toContain('<div class="bc-page" data-page="/news/album-out-now" data-section="news" data-item="news">');
  });

  it("sends a post's old address to its new one when its URL name changes, on every Site", async () => {
    const { owner, artist, main, tour } = await givenArtistWithTwoSites();
    const post = await publishPost(owner, artist.id, "Album out now", new Date("2026-07-01T23:30:00Z"));
    for (const [site, slug] of [[main, "news/{year}/{slug}"], [tour, "updates/{slug}"]] as const) {
      const layout = await createDetailLayout(db, owner, site.id, "news");
      await updatePageSettings(db, owner, layout.id, { title: "News post", slug, seoTitle: "", seoDescription: "" });
      await publishPage(db, owner, layout.id);
    }

    await saveNewsDraft(db, owner, artist.id, post.id, { title: "Album out now", slug: "new-album", summary: "", body: "", coverImage: "", tags: "", author: "" });
    // Not until the new name is published.
    expect((await visit(main, "/news/2026/album-out-now")).status).toBe(200);
    await givenPublishable(db, "news", artist.id, post.id);
    await publishNewsPost(db, owner, artist.id, post.id, { now });

    expect((await visit(main, "/news/2026/album-out-now")).resolved).toEqual({ redirect: "/news/2026/new-album" });
    expect((await visit(tour, "/updates/album-out-now")).resolved).toEqual({ redirect: "/updates/new-album" });
    expect((await visit(main, "/news/2026/new-album")).status).toBe(200);
    // The old name can be taken by another post, which then shows there.
    await publishPost(owner, artist.id, "Album out now", new Date("2026-08-01T12:00:00Z"));
    expect((await visit(main, "/news/2026/album-out-now")).status).toBe(200);
  });

  it("sends the Site's listed old addresses on, when nothing else answers there", async () => {
    const { owner, artist, main, tour } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Album out now", new Date("2026-07-01T23:30:00Z"));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    await updatePageSettings(db, owner, layout.id, { title: "News post", slug: "news/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, layout.id);
    await givenNewsPage(owner, main.id, {});
    const form = new FormData();
    form.set("redirects", "/news-archive | /news\n/news | /elsewhere\n/articles/{slug} | news\n/merch | https://shop.example.com\n/privacy | /elsewhere");
    await saveSiteRedirects(db, owner, main.id, form);

    expect((await visit(main, "/news-archive")).resolved).toEqual({ redirect: "/news" });
    expect((await visit(main, "/articles/album-out-now")).resolved).toEqual({ redirect: "/news/album-out-now" });
    expect((await visit(main, "/merch")).resolved).toEqual({ redirect: "https://shop.example.com/" });
    // A Page there wins; an item that isn't live, or another Site, finds nothing.
    expect((await visit(main, "/news")).status).toBe(200);
    expect((await visit(main, "/privacy")).status).toBe(200);
    expect((await visit(main, "/articles/no-such-post")).status).toBe(404);
    expect((await visit(tour, "/news-archive")).status).toBe(404);

    form.set("redirects", "/a | /b\nnews | /c");
    await expect(saveSiteRedirects(db, owner, main.id, form)).rejects.toMatchObject({ code: "redirect-invalid", field: "redirects" });
    expect((await redirectsForDesign(db, owner, main.id)).redirects).toContain("/news-archive | /news");
  });

  it("previews a news Detail layout with the newest live post, or an example, never an unpublished one", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await createNewsPost(db, owner, artist.id, { title: "Work in progress" });
    await publishPost(owner, artist.id, "Surprise tour", new Date(now.getTime() + 3600_000));
    const layout = await createDetailLayout(db, owner, main.id, "news");
    const token = await createPreviewLink(db, owner, layout.id, { now: day(1) });

    const preview = await visit(main, `/_preview/${token}`);
    expect(preview.resolved).toMatchObject({ isPreview: true });
    expect(preview.html).toContain("<h1>Example News post</h1>");
    expect(preview.html).not.toContain("Work in progress");
    expect(preview.html).not.toContain("Surprise tour");

    await publishPost(owner, artist.id, "Album out now", day(1));
    expect((await visit(main, `/_preview/${token}`)).html).toContain("<h1>Album out now</h1>");
  });

  it("shows the posts of a tag through that tag's own Detail layout, each post at one address only", async () => {
    const { owner, artist, main } = await givenArtistWithTwoSites();
    await publishPost(owner, artist.id, "Album out now", day(1));
    await publishPost(owner, artist.id, "Derry review", day(2), "Live  Review");
    await publishPost(owner, artist.id, "Club night", day(3), "club");
    await publishPage(db, owner, (await createDetailLayout(db, owner, main.id, "news")).id);
    const reviews = await createDetailLayout(db, owner, main.id, "news", { tag: " Live   Review " });
    expect((await editablePage(db, owner, reviews.id)).draft.path).toBe("/news/live-review/{slug}");
    await updatePageSettings(db, owner, reviews.id, { title: "Review", slug: "tour-dates/reviews/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, reviews.id);
    const club = await createDetailLayout(db, owner, main.id, "news", { tag: "club" });
    await updatePageSettings(db, owner, club.id, { title: "Club post", slug: "rocking-humdingers-club/{slug}", seoTitle: "", seoDescription: "" });
    await publishPage(db, owner, club.id);

    expect((await visit(main, "/tour-dates/reviews/derry-review")).html).toContain("<h1>Derry review</h1>");
    expect((await visit(main, "/rocking-humdingers-club/club-night")).html).toContain("<h1>Club night</h1>");
    expect((await visit(main, "/news/album-out-now")).html).toContain("<h1>Album out now</h1>");
    // Never at the main layout's address too, nor another tag's.
    expect((await visit(main, "/news/derry-review")).status).toBe(404);
    expect((await visit(main, "/tour-dates/reviews/club-night")).status).toBe(404);
    expect((await visit(main, "/tour-dates/reviews/album-out-now")).status).toBe(404);

    // Lists link each post to its own address, and can leave a section's posts out.
    await givenNewsPage(owner, main.id, { leaveOut: "Live Review, club" });
    const news = (await visit(main, "/news")).html!;
    expect(news).toContain('href="/news/album-out-now"');
    expect(news).not.toContain("Derry review");
    expect(news).not.toContain("Club night");
    const all = await createPage(db, owner, main.id, { title: "Everything", slug: "everything" });
    await addComponent(db, owner, all.id, "news-latest");
    await publishPage(db, owner, all.id);
    const everything = (await visit(main, "/everything")).html!;
    expect(everything).toContain('href="/tour-dates/reviews/derry-review"');
    expect(everything).toContain('href="/rocking-humdingers-club/club-night"');

    // Previews show a post the layout would show: one with its tag, or for the main layout one with none of those tags.
    const token = await createPreviewLink(db, owner, club.id, { now: day(1) });
    expect((await visit(main, `/_preview/${token}`)).html).toContain("<h1>Club night</h1>");
    await publishPost(owner, artist.id, "Newest review", now, "live review");
    const mainLayout = (await listSitePages(db, owner, main.id)).items.find((p) => p.detailOf === "news" && !p.detailTag)!;
    expect((await visit(main, `/_preview/${await createPreviewLink(db, owner, mainLayout.id, { now: day(1) })}`)).html).toContain("<h1>Album out now</h1>");
  });

  it("gives a tag one Detail layout, and only News posts tagged layouts", async () => {
    const { owner, main } = await givenArtistWithTwoSites();
    await createDetailLayout(db, owner, main.id, "news", { tag: "club" });
    await expect(createDetailLayout(db, owner, main.id, "news", { tag: "Club" })).rejects.toMatchObject({ code: "detail-layout-exists" });
    await expect(createDetailLayout(db, owner, main.id, "news", { tag: "a, b" })).rejects.toMatchObject({ code: "detail-tag-invalid", field: "tag" });
    await expect(createDetailLayout(db, owner, main.id, "gig", { tag: "club" })).rejects.toMatchObject({ code: "detail-tag-not-allowed" });
    // The main layout is still free to make.
    await createDetailLayout(db, owner, main.id, "news");
  });

  it("allows one Detail layout per Content type per Site, and its item Components only there", async () => {
    const { owner, main } = await givenArtistWithTwoSites();
    await createDetailLayout(db, owner, main.id, "news");
    await expect(createDetailLayout(db, owner, main.id, "news")).rejects.toMatchObject({ code: "detail-layout-exists" });
    const page = await createPage(db, owner, main.id, { title: "About", slug: "about" });
    await expect(addComponent(db, owner, page.id, "news-post-body")).rejects.toMatchObject({ code: "component-not-allowed" });
  });
});
