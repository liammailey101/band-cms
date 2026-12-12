import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The media library: copies spotted on upload, files replaced in place, focal points, list view, filters and bulk tags. */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";
let library = "";

async function png(colour: string, width = 64) {
  return new Uint8Array(await sharp({ create: { width, height: 48, channels: 3, background: colour } }).png().toBuffer());
}

async function upload(name: string, bytes: Uint8Array<ArrayBuffer>, tags = "live") {
  const form = new FormData();
  form.append("file", new File([bytes], name, { type: "image/png" }));
  form.append("tags", tags);
  return send(adminHost, `${library}/upload`, { method: "POST", multipart: form, cookie });
}

const idsOf = (location: string) => new URL(location, "http://x").searchParams.get("added")!.split(",");

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Library ${run}` }, cookie })).headers.location as string;
  library = `${artistPath}/media`;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  // Leave the list as it starts for other tests.
  await send(adminHost, "/midnight-mango/list-view", { method: "POST", form: { list: "media", view: "grid", back: "" }, cookie });
});

describe("the media library", () => {
  it("says when an upload is a file already in the library", async () => {
    const bytes = await png("#225588");
    await upload("IMG_2041.png", bytes);
    const again = await upload("copy.png", bytes);
    const shown = await send(adminHost, again.headers.location as string, { cookie });
    expect(shown.body).toContain("This looks like IMG_2041.png, already in the library");
    expect(shown.body).toContain("delete the new copy (copy.png)");
  });

  it("replaces a file in place, keeping the item, and refuses a file of another kind", async () => {
    const [id] = idsOf((await upload(`swap-${run}.png`, await png("#883322", 80))).headers.location as string);
    const form = new FormData();
    form.append("file", new File([await png("#228833", 120)], "new.png", { type: "image/png" }));
    const replaced = await send(adminHost, `${library}/${id}/replace`, { method: "POST", multipart: form, cookie });
    expect(replaced.headers.location).toBe(`${library}/${id}?replaced=1`);
    const item = await send(adminHost, replaced.headers.location as string, { cookie });
    expect(item.body).toContain("File replaced.");
    expect(item.body).toContain("120 × 48 pixels");
    expect(item.body).toContain("w120.webp?v=2");

    const pdf = new FormData();
    pdf.append("file", new File(["%PDF-1.4 x"], "rider.pdf", { type: "application/pdf" }));
    const refused = await send(adminHost, `${library}/${id}/replace`, { method: "POST", multipart: pdf, cookie });
    expect(refused.headers.location).toContain("error=media-replace-kind");
  });

  it("saves a photo's focal point", async () => {
    const [id] = idsOf((await upload(`focus-${run}.png`, await png("#333399"))).headers.location as string);
    const saved = await send(adminHost, `${library}/${id}/focal`, { method: "POST", form: { x: "20", y: "75" }, cookie });
    const item = await send(adminHost, saved.headers.location as string, { cookie });
    expect(item.body).toContain("Focal point saved.");
    expect(item.body).toMatch(/id="focal-x"[^>]*value="20"/);
    expect((await send(adminHost, `${library}/${id}/focal`, { method: "POST", form: { x: "", y: "5" }, cookie })).headers.location).toContain("error=focal-point-invalid");
  });

  it("is seen as a list with details once chosen, and filters by alt text and use", async () => {
    await send(adminHost, "/midnight-mango/list-view", { method: "POST", form: { list: "media", view: "list", back: `${library.replace("/midnight-mango", "")}?alt=missing` }, cookie });
    const list = await send(adminHost, `${library}?alt=missing&used=no`, { cookie });
    expect(list.body).toContain("Media, with details");
    expect(list.body).toContain('aria-pressed="true"');
    expect(list.body).toContain("Alt text: Needs alt text");
  });

  it("adds tags to every ticked item", async () => {
    const [id] = idsOf((await upload(`bulk-${run}.png`, await png("#aa7711"))).headers.location as string);
    const tagged = await send(adminHost, `${library}/bulk`, { method: "POST", form: { action: "add-tags", ids: id, tags: "Press, 1979", back: "" }, cookie });
    const shown = await send(adminHost, tagged.headers.location as string, { cookie });
    expect(shown.body).toContain("Tagged 1 item.");
    expect(shown.body).toContain("1979, live, press");
  });
});
