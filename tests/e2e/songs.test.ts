import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/** Editors add Songs; the Artist's Sites list them, show each one's page, and link Release tracks to them. */
const run = Date.now().toString(36);
const host = `songs-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string | string[]> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("songs", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Song check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `songs-${run}`, subdomain: `songs-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("publishes a Song at the Song layout's address, listed A to Z and linked from tracklists", async () => {
    const created = await post(`${artistPath}/songs/create`, { title: "Teenage Kicks", writers: "John O'Neill" });
    const editor = (created.headers.location as string).split("?")[0];
    expect(created.headers.location).toBe(`${editor}?saved=1`);
    const published = await post(`${editor}/publish`, { title: "Teenage Kicks", slug: "", writers: "John O'Neill", notes: "John Peel played it twice in a row.", lyrics: "Are teenage dreams so hard to beat?" });
    expect(published.headers.location).toBe(`${editor}?published=1`);

    const release = (await post(`${artistPath}/releases/create`, { title: "Teenage Kicks EP", type: "ep", releaseDate: "1978-09-01", trackTitle: ["Teenage Kicks"], trackLength: [""], trackLyrics: [""] })).headers.location as string;
    await post(`${release.split("?")[0]}/publish`, { title: "Teenage Kicks EP", slug: "", type: "ep", releaseDate: "1978-09-01", label: "", artwork: await uploadReadyPhoto(cookie, artistPath), trackTitle: ["Teenage Kicks"], trackLength: [""], trackLyrics: [""] });

    const builder = (await post(`${sitePath}/pages`, { title: "Songs", slug: "songs-list" })).headers.location as string;
    await post(`${builder}/components`, { type: "song-list" });
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
    const songLayout = (await post(`${sitePath}/detail-layouts`, { contentType: "song" })).headers.location as string;
    await post(`${songLayout}/settings`, { title: "Song", slug: "music/songs/{slug}", seoTitle: "", seoDescription: "" });
    expect((await post(`${songLayout}/publish`)).headers.location).toBe(`${songLayout}?published=1`);
    const releaseLayout = (await post(`${sitePath}/detail-layouts`, { contentType: "release" })).headers.location as string;
    await post(`${releaseLayout}/publish`);

    expect((await get(host, "/songs-list")).body).toContain('<a href="/music/songs/teenage-kicks">Teenage Kicks</a>');
    const page = await get(host, "/music/songs/teenage-kicks");
    expect(page.status).toBe(200);
    expect(page.body).toContain("<h1>Teenage Kicks</h1>");
    expect(page.body).toContain("John Peel played it twice in a row.");
    expect(page.body).toContain('<a href="/releases/teenage-kicks-ep">Teenage Kicks EP</a>');
    expect((await get(host, "/releases/teenage-kicks-ep")).body).toContain('<a href="/music/songs/teenage-kicks">Teenage Kicks</a>');
  });

  it("refuses a Song with no title, pointing at the title box", async () => {
    const refused = await post(`${artistPath}/songs/create`, { title: " " });
    expect(refused.headers.location).toBe(`${artistPath}/songs/new?error=title-missing&field=title`);
  });
});
