import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Editors build Video galleries from YouTube and Vimeo links and uploads; the Artist's Sites list them and play them. */
const run = Date.now().toString(36);
const host = `videos-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string | string[]> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

async function upload(name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  form.append("tags", "video");
  await send(adminHost, `${artistPath}/media/upload`, { method: "POST", multipart: form, cookie });
  const library = await send(adminHost, `${artistPath}/media?q=${encodeURIComponent(name)}`, { cookie });
  return /href="\/midnight-mango\/artists\/[0-9a-f-]{36}\/media\/([0-9a-f-]{36})"/.exec(library.body)![1];
}

describe("video galleries", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Video check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `videos-${run}`, subdomain: `videos-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("adds videos from links and uploads, keeps the order posted, and plays them on the Artist's Sites", async () => {
    const mp4 = await upload(`encore-${run}.mp4`, new Uint8Array(Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00", "latin1")), "video/mp4");
    const vtt = await upload(`encore-${run}.vtt`, new TextEncoder().encode("WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n"), "text/vtt");
    const created = await post(`${artistPath}/video-galleries/create`, { title: "Ulster Hall 1979", date: "1979-12-10" });
    const editor = (created.headers.location as string).split("?")[0];

    const base = { title: "Ulster Hall 1979", slug: "", date: "1979-12-10", description: "The whole set, filmed from the balcony.", cover: "" };
    const saved = await post(`${editor}/save`, { ...base, addLinks: "https://www.youtube.com/watch?v=dQw4w9WgXcQ\nhttps://vimeo.com/76979871", addUpload: [mp4] });
    expect(saved.headers.location).toBe(`${editor}?saved=1`);
    const screen = await send(adminHost, editor, { cookie });
    expect(screen.body).toContain("YouTube video dQw4w9WgXcQ");
    expect(screen.body).toContain(`Uploaded: encore-${run}<`);

    // Reordered, as dragging or Move up leaves the rows, with titles and captions for the upload.
    const published = await post(`${editor}/publish`, {
      ...base,
      videoSource: ["upload", "youtube", "vimeo"],
      videoRef: [mp4, "dQw4w9WgXcQ", "76979871"],
      videoTitle: ["Encore", "Teenage Kicks", "Jimmy Jimmy"],
      videoDescription: ["", "The opener.", ""],
      videoCaptions: [vtt, "", ""],
    });
    expect(published.headers.location).toBe(`${editor}?published=1`);

    const builder = (await post(`${sitePath}/pages`, { title: "video list", slug: "video-list" })).headers.location as string;
    await post(`${builder}/components`, { type: "video-gallery-list" });
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
    const layout = (await post(`${sitePath}/detail-layouts`, { contentType: "video-gallery" })).headers.location as string;
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);

    const list = await get(host, "/video-list");
    expect(list.body).toContain('href="/videos/ulster-hall-1979"');
    expect(list.body).toContain("3 videos");
    expect(list.body).toContain("The whole set, filmed from the balcony.");
    // Players load once the visitor allows cookies.
    const shown = await send(host, "/videos/ulster-hall-1979", { cookie: "bc_consent=all" });
    expect(shown.status).toBe(200);
    expect(shown.body.indexOf(`/_media/${mp4}/original`)).toBeLessThan(shown.body.indexOf("youtube-nocookie.com/embed/dQw4w9WgXcQ"));
    expect(shown.body).toContain('title="Teenage Kicks (YouTube video)"');
    expect(shown.body).toContain("player.vimeo.com/video/76979871?dnt=1");
    expect(shown.body).toContain(`<track kind="captions" src="/_media/${vtt}/original"`);
    const captions = await get(host, `/_media/${vtt}/original`);
    expect(captions.headers["content-type"]).toContain("text/vtt");

    // Ticking Remove takes a video out on save.
    const removed = await post(`${editor}/publish`, {
      ...base,
      videoSource: ["upload", "youtube", "vimeo"],
      videoRef: [mp4, "dQw4w9WgXcQ", "76979871"],
      videoTitle: ["", "", ""],
      videoDescription: ["", "", ""],
      videoCaptions: [vtt, "", ""],
      videoRemove: ["vimeo:76979871"],
    });
    expect(removed.headers.location).toBe(`${editor}?published=1`);
    expect((await get(host, "/video-list")).body).toContain("2 videos");
  });

  it("refuses a link that names no YouTube or Vimeo video, pointing at the links box", async () => {
    const created = await post(`${artistPath}/video-galleries/create`, { title: "Bad links", date: "1979-12-10" });
    const editor = (created.headers.location as string).split("?")[0];
    const refused = await post(`${editor}/save`, { title: "Bad links", slug: "", date: "1979-12-10", description: "", cover: "", addLinks: "https://example.com/clip" });
    expect(refused.headers.location).toBe(`${editor}?error=video-link-invalid&field=addLinks`);
  });
});
