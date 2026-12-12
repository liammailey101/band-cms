import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Staff upload to an Artist's media library, put an image on a Page, and visitors get resized copies. */
const run = Date.now().toString(36);
const siteHost = `undertones.${platformDomain}`;
let cookie = "";
let library = "";
let sitePath = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

async function upload(name: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type }));
  form.append("tags", "e2e");
  return send(adminHost, `${library}/upload`, { method: "POST", multipart: form, cookie });
}

describe("the media library", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    library = /href="(\/midnight-mango\/artists\/[0-9a-f-]{36}\/media)"/.exec(home.body)![1];
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
  });

  it("uploads an image, puts it on a Page once it has alt text, and serves resized copies on the Site only", async () => {
    const photo = await sharp({ create: { width: 1200, height: 800, channels: 3, background: "#225588" } }).jpeg().toBuffer();
    const uploaded = await upload(`Stage ${run}.jpg`, new Uint8Array(photo), "image/jpeg");
    expect(uploaded.headers.location).toMatch(new RegExp(`^${library}\\?uploaded=1&added=`));

    const listing = await send(adminHost, `${library}?q=${run}`, { cookie });
    const mediaId = new URL(uploaded.headers.location as string, "http://x").searchParams.get("added")!;
    const itemPath = `${library}/${mediaId}`;
    expect(listing.body).toContain("Needs alt text");

    // A Page with the image can't be published until the image has alt text.
    const created = await post(`${sitePath}/pages`, { title: `Gallery ${run}`, slug: `gallery-${run}` });
    const builder = created.headers.location as string;
    await post(`${builder}/components`, { type: "image" });
    const builderPage = await send(adminHost, builder, { cookie });
    const componentId = /id="c-([0-9a-f-]{36})"/.exec(builderPage.body)![1];
    // The chosen Component's settings, in the panel, offer a photo from the media browser, which lists the image.
    expect((await send(adminHost, `${builder}?component=${componentId}`, { cookie })).body).toContain("Choose photo");
    const browsed = JSON.parse((await send(adminHost, `${library}/browse?type=image&q=${run}`, { cookie })).body);
    expect(browsed.items).toContainEqual(expect.objectContaining({ id: mediaId, title: `Stage ${run}`, needsAltText: true }));
    // Asked for by id (items just uploaded), only those of the kind asked for come back.
    const byId = JSON.parse((await send(adminHost, `${library}/browse?type=image&ids=${mediaId},not-an-id`, { cookie })).body);
    expect(byId.items.map((item: { id: string }) => item.id)).toEqual([mediaId]);
    expect(JSON.parse((await send(adminHost, `${library}/browse?type=video&ids=${mediaId}`, { cookie })).body).items).toEqual([]);
    // Its alt text can't be set to nothing from the browser.
    const empty = await send(adminHost, `${library}/${mediaId}/alt-text`, { method: "POST", form: { altText: "  " }, cookie, headers: { accept: "application/json" } });
    expect(empty.status).not.toBe(200);
    expect(JSON.parse(empty.body)).toEqual(expect.objectContaining({ field: "altText", message: "Say what the photo shows, for people who can't see it." }));
    await post(`${builder}/components/${componentId}`, { image: mediaId, caption: "Encore", width: "wide" });
    // Once chosen, it shows as a card that says it needs alt text.
    expect((await send(adminHost, `${builder}?component=${componentId}`, { cookie })).body).toContain("Needs alt text before it can be published");
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?error=image-needs-alt`);

    // Alt text that says nothing, and a long credit: every problem comes back for the error summary.
    const refused = (await post(`${itemPath}/save`, { title: `Stage ${run}`, altText: "photo", credit: "x".repeat(121), tags: "live" })).headers.location as string;
    expect(refused).toBe(`${itemPath}?error=alt-text-unhelpful&field=altText&problems=altText%3Aalt-text-unhelpful%2Ccredit%3Acredit-too-long`);
    const summary = await send(adminHost, refused, { cookie });
    expect(summary.body).toContain("There is a problem");
    expect(summary.body).toContain('href="#media-credit"');
    expect(summary.body).toContain("<title>Error: Media");

    await post(`${itemPath}/save`, { title: `Stage ${run}`, altText: "The band on stage under blue lights", tags: "live" });
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);

    const page = await get(siteHost, `/gallery-${run}`);
    expect(page.body).toContain('alt="The band on stage under blue lights"');
    expect(page.body).toContain(`/_media/${mediaId}/w640.webp 640w`);
    expect(page.body).toContain("<figcaption>Encore</figcaption>");

    const copy = await get(siteHost, `/_media/${mediaId}/w640.webp`);
    expect(copy.status).toBe(200);
    expect(copy.headers["content-type"]).toBe("image/webp");
    // The address names the file's version (none for the first), so browsers keep it; replacing the file gives a new address.
    expect(copy.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect((await get(siteHost, `/_media/${mediaId}/w640.webp?v=2`)).headers["cache-control"]).toBe("public, max-age=86400");
    expect((await sharp(copy.bytes).metadata()).width).toBe(640);
    expect((await get(siteHost, `/_media/${mediaId}/original`)).status).toBe(404);

    // The item screen lists where it is used before deleting.
    const item = await send(adminHost, itemPath, { cookie });
    expect(item.body).toContain(`Gallery ${run}`);
  });

  it("serves media only on its own Artist's Sites", async () => {
    const pdf = new TextEncoder().encode(`%PDF-1.7 press kit ${run}`);
    const mediaId = new URL((await upload(`EPK ${run}.pdf`, pdf, "application/pdf")).headers.location as string, "http://x").searchParams.get("added")!;
    expect((await get(siteHost, `/_media/${mediaId}/original`)).body).toContain(`press kit ${run}`);

    const other = `media-${run}`;
    const artistPath = (await post("/midnight-mango/artists", { name: `Media check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: other, subdomain: other });
    const elsewhere = await get(`${other}.${platformDomain}`, `/_media/${mediaId}/original`);
    await post(`${artistPath}/remove/confirm`);
    expect(elsewhere.status).toBe(404);
  });

  it("refuses files it can't vouch for", async () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect((await upload("logo.svg", svg, "image/svg+xml")).headers.location).toBe(`${library}?error=media-unsupported&field=file`);
  });
});
