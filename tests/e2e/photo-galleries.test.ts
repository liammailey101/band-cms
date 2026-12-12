import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Editors build Photo galleries from the media library; the Artist's Sites list them and show each with a lightbox. */
const run = Date.now().toString(36);
const host = `photos-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string | string[]> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

async function uploadPhoto(name: string) {
  const bytes = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#663399" } }).png().toBuffer();
  const upload = new FormData();
  upload.append("file", new File([new Uint8Array(bytes)], `${name}.png`, { type: "image/png" }));
  upload.append("tags", "gallery");
  await send(adminHost, `${artistPath}/media/upload`, { method: "POST", multipart: upload, cookie });
  const library = await send(adminHost, `${artistPath}/media?q=${name}`, { cookie });
  const itemPath = /href="(\/midnight-mango\/artists\/[0-9a-f-]{36}\/media\/[0-9a-f-]{36})"/.exec(library.body)![1];
  await post(`${itemPath}/save`, { title: name, altText: `Photo called ${name}`, tags: "gallery" });
  return itemPath.split("/").pop()!;
}

describe("photo galleries", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Gallery check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `photos-${run}`, subdomain: `photos-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("adds photos from the library, keeps the order posted, and shows the gallery on the Artist's Sites", async () => {
    const first = await uploadPhoto(`first-${run}`);
    const second = await uploadPhoto(`second-${run}`);
    const created = await post(`${artistPath}/photo-galleries/create`, { title: "Belfast 1979", date: "1979-12-10" });
    const editor = (created.headers.location as string).split("?")[0];

    const base = { title: "Belfast 1979", slug: "", date: "1979-12-10", description: "Encore night at the Ulster Hall.", cover: "" };
    await post(`${editor}/save`, { ...base, addPhoto: [first, second] });
    // Reordered, as dragging or Move up leaves the rows, with a caption on the first.
    const published = await post(`${editor}/publish`, { ...base, photoMedia: [second, first], photoCaption: ["Encore", ""], photoCredit: ["Jane Doe", ""] });
    expect(published.headers.location).toBe(`${editor}?published=1`);

    const builder = (await post(`${sitePath}/pages`, { title: "photos", slug: "photos" })).headers.location as string;
    await post(`${builder}/components`, { type: "photo-gallery-list" });
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
    const layout = (await post(`${sitePath}/detail-layouts`, { contentType: "photo-gallery" })).headers.location as string;
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);

    const list = await get(host, "/photos");
    expect(list.body).toContain('href="/photos/belfast-1979"');
    expect(list.body).toContain("2 photos");
    const shown = await get(host, "/photos/belfast-1979");
    expect(shown.status).toBe(200);
    expect(shown.body.indexOf(`Photo called second-${run}`)).toBeLessThan(shown.body.indexOf(`Photo called first-${run}`));
    expect(shown.body).toContain("Photo: Jane Doe");
    expect(shown.body).toContain("c-photo-gallery__lightbox");
    expect(shown.body).toContain('<p class="c-photo-gallery-header__description">Encore night at the Ulster Hall.</p>');

    // Ticking Remove takes a photo out on save.
    await post(`${editor}/publish`, { ...base, photoMedia: [second, first], photoCaption: ["", ""], photoCredit: ["", ""], photoRemove: [first] });
    expect((await get(host, "/photos")).body).toContain("1 photo<");
  });

  it("lets Editors set the order of the Artist's galleries, refusing an order that misses one", async () => {
    const galleryId = async (title: string, date: string) => {
      const created = await post(`${artistPath}/photo-galleries/create`, { title, date });
      return (created.headers.location as string).split("?")[0].split("/").pop()!;
    };
    const derry = await galleryId(`Derry ${run}`, "1977-01-01");
    const london = await galleryId(`London ${run}`, "1980-01-01");
    const list = await send(adminHost, `${artistPath}/photo-galleries`, { cookie });
    expect(list.body).toContain(`href="${artistPath}/photo-galleries/order"`);

    const screen = await send(adminHost, `${artistPath}/photo-galleries/order`, { cookie });
    expect(screen.status).toBe(200);
    const ids = [...screen.body.matchAll(/name="gallery" value="([0-9a-f-]{36})"/g)].map((m) => m[1]);
    expect(ids.indexOf(london)).toBeLessThan(ids.indexOf(derry));

    const reordered = [derry, ...ids.filter((id) => id !== derry)];
    expect((await post(`${artistPath}/photo-galleries/order/save`, { gallery: reordered })).headers.location).toBe(`${artistPath}/photo-galleries/order?saved=1`);
    const after = await send(adminHost, `${artistPath}/photo-galleries/order`, { cookie });
    expect([...after.body.matchAll(/name="gallery" value="([0-9a-f-]{36})"/g)].map((m) => m[1])).toEqual(reordered);

    expect((await post(`${artistPath}/photo-galleries/order/save`, { gallery: [derry] })).headers.location).toBe(
      `${artistPath}/photo-galleries/order?error=gallery-order-invalid`,
    );
  });

  it("refuses a gallery without a date, pointing at the field", async () => {
    const refused = await post(`${artistPath}/photo-galleries/create`, { title: "No date", date: "" });
    expect(refused.headers.location).toBe(`${artistPath}/photo-galleries/new?error=gallery-date-invalid&field=date`);
  });
});
