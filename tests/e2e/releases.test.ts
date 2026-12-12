import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/** Editors add Releases; the Artist's Sites show a discography, the latest release and each Release through its Detail layout. */
const run = Date.now().toString(36);
const host = `releases-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

type Form = Record<string, string | string[]>;

function post(path: string, form: Form = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

const release = (input: Form): Form => ({
  title: "The Undertones",
  slug: "",
  type: "album",
  releaseDate: "1979-05-13",
  label: "Sire",
  artwork: "",
  trackTitle: ["Family Entertainment", "Teenage Kicks", ""],
  trackLength: ["2:31", "2:27", ""],
  trackLyrics: ["", "Are teenage dreams so hard to beat?", ""],
  smartLink: "https://smart.example/undertones",
  preSaveLink: "",
  "stream-spotify": "https://spotify.example/u",
  buyLinks: "Vinyl | https://shop.example/lp",
  story: "Recorded at Eden Studios.",
  personnel: "Feargal Sharkey | vocals",
  credits: "Produced by Roger Bechirian.",
  ...input,
});

async function publishPageWith(slug: string, type: string, settings: Record<string, string>) {
  const builder = (await post(`${sitePath}/pages`, { title: slug, slug })).headers.location as string;
  await post(`${builder}/components`, { type });
  const componentId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, builder, { cookie })).body)![1];
  await post(`${builder}/components/${componentId}`, settings);
  expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
}

describe("releases", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Release check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `releases-${run}`, subdomain: `releases-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("saves the tracklist in the order posted and shows the Release on the Artist's Sites", async () => {
    const created = await post(`${artistPath}/releases/create`, release({}));
    const editor = (created.headers.location as string).split("?")[0];
    // Reordered, as dragging or Move up leaves the rows.
    const reordered = release({ artwork: await uploadReadyPhoto(cookie, artistPath), trackTitle: ["Teenage Kicks", "Family Entertainment"], trackLength: ["2:27", "2:31"], trackLyrics: ["Are teenage dreams so hard to beat?", ""] });
    expect((await post(`${editor}/publish`, reordered)).headers.location).toBe(`${editor}?published=1`);
    const screen = (await send(adminHost, editor, { cookie })).body;
    expect(screen.indexOf('value="Teenage Kicks"')).toBeLessThan(screen.indexOf('value="Family Entertainment"'));

    await publishPageWith("music", "release-discography", { heading: "Discography", type: "", groupByType: "on" });
    await publishPageWith("latest", "release-latest", { heading: "Out now", showArtwork: "on" });
    const layout = (await post(`${sitePath}/detail-layouts`, { contentType: "release" })).headers.location as string;
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);

    expect((await get(host, "/music")).body).toContain('href="/releases/the-undertones"');
    expect((await get(host, "/latest")).body).toContain('href="https://smart.example/undertones"');
    const shown = await get(host, "/releases/the-undertones");
    expect(shown.status).toBe(200);
    expect(shown.body).toContain("<h1>The Undertones</h1>");
    expect(shown.body).toMatch(/Teenage Kicks[\s\S]*Family Entertainment/);
    expect(shown.body).toContain("<dt>Feargal Sharkey</dt>");
  });

  it("refuses a track with no title, pointing at the tracklist", async () => {
    const refused = await post(`${artistPath}/releases/create`, release({ trackTitle: [""], trackLength: ["3:00"], trackLyrics: [""] }));
    expect(refused.headers.location).toBe(`${artistPath}/releases/new?error=release-track-invalid&field=tracks`);
  });
});
