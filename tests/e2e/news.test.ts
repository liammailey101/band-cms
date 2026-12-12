import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/** Editors write News posts; every Site of the Artist lists them, pages them, and shows each through its news Detail layout. */
const run = Date.now().toString(36);
const mainHost = `news-${run}.${platformDomain}`;
const tourHost = `news-${run}-tour.${platformDomain}`;
let cookie = "";
let artistPath = "";
let newsPath = "";
const sitePaths: string[] = [];

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

let cover = "";

async function writePost(title: string, extra: Record<string, string> = {}) {
  cover ||= await uploadReadyPhoto(cookie, artistPath);
  const editor = (await post(`${newsPath}/create`, { title })).headers.location as string;
  const published = await post(`${editor}/publish`, {
    title,
    slug: "",
    summary: `All about ${title}`,
    body: `## ${title}\n\nMore to come.`,
    coverImage: cover,
    tags: "tour",
    goLiveAt: "",
    ...extra,
  });
  return { editor, published };
}

async function publishPageWith(sitePath: string, slug: string, type: string, settings: Record<string, string>) {
  const builder = (await post(`${sitePath}/pages`, { title: slug, slug })).headers.location as string;
  await post(`${builder}/components`, { type });
  const componentId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, builder, { cookie })).body)![1];
  await post(`${builder}/components/${componentId}`, settings);
  expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
}

describe("news", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `News check ${run}` })).headers.location as string;
    newsPath = `${artistPath}/news`;
    for (const subdomain of [`news-${run}`, `news-${run}-tour`]) await post(`${artistPath}/sites`, { name: subdomain, subdomain });
    const artistScreen = await send(adminHost, artistPath, { cookie });
    sitePaths.push(...[...artistScreen.body.matchAll(/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/g)].map((m) => m[1]));
    expect(new Set(sitePaths).size).toBe(2);
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("publishes posts to every Site of the Artist, paged at stable addresses and shown through the Detail layout", async () => {
    const [mainSite, tourSite] = [...new Set(sitePaths)];
    const first = await writePost("First gig", { goLiveAt: "2026-06-01T20:00", author: "Jane Doe" });
    expect(first.published.headers.location).toBe(`${first.editor}?published=1`);
    await writePost("Second gig");
    const later = await writePost("Secret show", { goLiveAt: "2099-01-01T09:00" });
    expect((await send(adminHost, later.editor, { cookie })).body).toContain("Scheduled");

    await publishPageWith(mainSite, "news", "news-list", { heading: "News", pageSize: "1", tag: "", layout: "list" });
    const layout = (await post(`${mainSite}/detail-layouts`, { contentType: "news" })).headers.location as string;
    await post(`${layout}/settings`, { title: "News post", slug: "news/{year}/{slug}", seoTitle: "", seoDescription: "" });
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);
    await publishPageWith(tourSite, "latest", "news-latest", { heading: "Latest", count: "5", tag: "", moreLink: "", moreLabel: "" });

    const page1 = await get(mainHost, "/news");
    expect(page1.body).toContain("Second gig");
    expect(page1.body).not.toContain("First gig");
    expect(page1.body).toContain('href="/news/page/2"');
    const page2 = await get(mainHost, "/news/page/2");
    expect(page2.body).toContain('href="/news/2026/first-gig"');
    expect((await get(mainHost, "/news/page/3")).status).toBe(404);

    const detail = await get(mainHost, "/news/2026/first-gig");
    expect(detail.status).toBe(200);
    expect(detail.body).toContain("<h1>First gig</h1>");
    expect(detail.body).toContain("<title>First gig</title>");
    expect(detail.body).toContain('<time dateTime="2026-06-01">1 June 2026</time> · <span class="c-news-post-header__author">By Jane Doe</span>');

    const tour = await get(tourHost, "/latest");
    expect(tour.body).toContain("First gig");
    expect(tour.body).toContain("Second gig");
    // The latest news strip leaves authors out unless set to show them.
    expect(tour.body).not.toContain("Jane Doe");
    for (const body of [page1.body, page2.body, tour.body]) expect(body).not.toContain("Secret show");
    expect((await get(mainHost, "/news/2099/secret-show")).status).toBe(404);
  });

  it("refuses a go-live time that isn't one", async () => {
    const { editor, published } = await writePost("Bad date", { goLiveAt: "2026-02-30T09:00" });
    expect(published.headers.location).toBe(`${editor}?error=go-live-invalid&field=goLiveAt`);
  });
});
