import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOrigin, inBrowser } from "./browser";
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

  it("opens an item in a side panel and saves its details there, staying in the library", async () => {
    const [id] = idsOf((await upload(`panel-${run}.png`, await png("#552288"))).headers.location as string);
    const panel = await send(adminHost, `${library}?type=image&item=${id}`, { cookie });
    expect(panel.body).toContain('id="media-panel-title"');
    expect(panel.body).toContain("Replace file, focal point or delete");

    const saved = await send(adminHost, `${library}/${id}/save`, {
      method: "POST",
      form: { back: `?type=image&item=${id}`, title: `Panel ${run}`, altText: "Purple square", tags: "live" },
      cookie,
    });
    expect(saved.headers.location).toBe(`${library}?type=image&item=${id}&saved=1`);
    const refused = await send(adminHost, `${library}/${id}/save`, { method: "POST", form: { back: `?item=${id}`, title: "", tags: "live" }, cookie });
    expect(refused.headers.location).toContain(`${library}?item=${id}&error=`);
  });

  it("answers a script's upload in JSON, with the reason when refused", async () => {
    const form = new FormData();
    form.append("file", new File([await png("#118811")], `json-${run}.png`, { type: "image/png" }));
    form.append("altText", "A green square");
    const refused = await send(adminHost, `${library}/upload-one`, { method: "POST", multipart: form, cookie });
    expect(refused.status).toBe(422);
    expect(JSON.parse(refused.body)).toMatchObject({ error: "tags-missing", message: expect.stringContaining("Add at least one tag") });
    form.append("tags", "live");
    const added = await send(adminHost, `${library}/upload-one`, { method: "POST", multipart: form, cookie });
    expect(JSON.parse(added.body).id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("uploads dropped or chosen files one by one, with alt text and tags", async () => {
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${library}`);
      await page.getByRole("link", { name: "Upload", exact: true }).click();
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: "Choose files" }).click();
      await (await chooser).setFiles([
        { name: `drop-a-${run}.png`, mimeType: "image/png", buffer: Buffer.from(await png("#991111")) },
        { name: `drop-b-${run}.png`, mimeType: "image/png", buffer: Buffer.from(await png("#119911")) },
      ]);
      await page.getByLabel(`Alt text for drop-a-${run}.png`).fill("A red square");
      // Photos need a tag: the batch stops at the first, and the tag field says why and takes focus.
      await page.getByRole("button", { name: "Upload 2 files" }).click();
      await page.getByText("Add at least one tag", { exact: false }).first().waitFor();
      expect(await page.evaluate(() => document.activeElement?.id)).toBe("upload-tags");
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
      await page.getByRole("combobox", { name: "Tags for these files" }).fill("dropped");
      await page.getByRole("combobox", { name: "Tags for these files" }).press("Enter");
      await page.getByRole("button", { name: "Upload 2 files" }).click();
      await page.waitForURL(/uploaded=2/);
      expect(await page.getByText("2 items added to the library.").count()).toBe(1);
    });
  });

  it("shows the newly chosen item's own tags when another item is opened from the panel", async () => {
    const [first] = idsOf((await upload(`switch-a-${run}.png`, await png("#224466"), `alpha${run}`)).headers.location as string);
    const [second] = idsOf((await upload(`switch-b-${run}.png`, await png("#446622"), `beta${run}`)).headers.location as string);
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${library}?q=switch-&item=${first}`);
      await page.getByRole("button", { name: `Remove tag alpha${run}` }).waitFor();
      await page.locator(`a[href*="item=${second}"]`).first().click();
      await page.getByRole("button", { name: `Remove tag beta${run}` }).waitFor();
      expect(await page.getByRole("button", { name: `Remove tag alpha${run}` }).count()).toBe(0);
      // The newly opened panel takes focus, as the first did.
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-labelledby"))).toBe("media-panel-title");
    });
  });
});

describe("the media browser", () => {
  it("chooses a News post's cover from a searchable grid, keeps focus inside, and returns it to the button", async () => {
    const [id] = idsOf((await upload(`browse-${run}.png`, await png("#aa5500"))).headers.location as string);
    const created = await send(adminHost, `${artistPath}/news/create`, { method: "POST", form: { title: `Browse ${run}` }, cookie });
    const post = (created.headers.location as string).split("?")[0];
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${post}`);
      const choose = page.getByRole("button", { name: /Choose photo/ });
      await choose.click();
      const dialog = page.getByRole("dialog", { name: "Choose a photo" });
      // The search box takes focus as it opens.
      expect(await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type)).toBe("search");
      await dialog.getByLabel("Search").fill(`browse-${run}`);
      await dialog.getByRole("button", { name: new RegExp(`browse-${run}`, "i") }).click();
      await dialog.getByRole("heading", { name: new RegExp(`browse-${run}`, "i") }).waitFor();
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      // Tab stays inside the open browser.
      for (let i = 0; i < 12; i += 1) await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
      await dialog.getByRole("button", { name: "Use this photo" }).click();
      await page.getByRole("button", { name: /Change photo/ }).waitFor();
      expect(await page.evaluate(() => document.activeElement?.textContent)).toContain("Change photo");
      expect(await page.locator('input[type="hidden"][name="coverImage"]').inputValue()).toBe(id);
    });
  });

  it.each([
    ["light", "light", "light"],
    ["dark", "dark", "light"],
    ["system, on a device set to dark", "system", "dark"],
  ] as const)("opens in the admin's %s theme, on the theme's popover colours (#252)", async (_, theme, device) => {
    await upload(`theme-${theme}-${run}.png`, await png("#2255aa"));
    const created = await send(adminHost, `${artistPath}/news/create`, { method: "POST", form: { title: `Theme ${theme} ${run}` }, cookie });
    const post = (created.headers.location as string).split("?")[0];
    await inBrowser(cookie, async (page) => {
      await page.context().addCookies([{ name: "bc-admin-theme", value: theme, domain: adminHost, path: "/" }]);
      await page.emulateMedia({ colorScheme: device });
      await page.goto(`${adminOrigin()}${post}`);
      await page.getByRole("button", { name: /Choose photo/ }).click();
      const dialog = page.getByRole("dialog", { name: "Choose a photo" });
      await dialog.waitFor();
      // The dialog sits inside the themed element, so the theme's popover colours reach it.
      const colours = await page.evaluate(() => {
        const open = document.querySelector("dialog[open]")!;
        const themed = document.querySelector("[data-theme]")!;
        const probe = document.createElement("div");
        probe.style.background = "var(--popover)";
        probe.style.color = "var(--popover-foreground)";
        themed.append(probe);
        const expected = { background: getComputedStyle(probe).backgroundColor, text: getComputedStyle(probe).color };
        probe.remove();
        return { inside: themed.contains(open), background: getComputedStyle(open).backgroundColor, text: getComputedStyle(open).color, expected };
      });
      expect(colours.inside).toBe(true);
      expect(colours.background).not.toBe("rgba(0, 0, 0, 0)");
      expect({ background: colours.background, text: colours.text }).toEqual(colours.expected);
      const axe = await new AxeBuilder({ page }).include("dialog[open]").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });

  it("adds several photos to a gallery in the order picked, uploading one there and giving another its alt text", async () => {
    const [needsAlt] = idsOf((await upload(`pick-a-${run}.png`, await png("#5500aa"))).headers.location as string);
    const created = await send(adminHost, `${artistPath}/photo-galleries/create`, { method: "POST", form: { title: `Pick ${run}`, date: "1979-12-10" }, cookie });
    const gallery = (created.headers.location as string).split("?")[0];
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${gallery}`);
      await page.getByRole("button", { name: "Choose photos" }).click();
      const dialog = page.getByRole("dialog", { name: "Choose photos" });
      // First the one needing alt text, given it in the preview.
      await dialog.getByLabel("Search").fill(`pick-a-${run}`);
      await dialog.getByRole("button", { name: new RegExp(`pick-a-${run}`, "i") }).click();
      // Saving it empty says what's needed, and keeps focus in the box.
      await dialog.getByRole("button", { name: "Save alt text" }).click();
      await dialog.getByText("Say what the photo shows, for people who can't see it.", { exact: true }).waitFor();
      expect(await page.evaluate(() => document.activeElement?.getAttribute("name"))).toBe("altText");
      await dialog.getByRole("textbox", { name: "Alt text" }).fill("A purple square");
      await dialog.getByRole("button", { name: "Save alt text" }).click();
      await dialog.getByText("A purple square").waitFor();
      // The form goes; focus goes to the line saying it was saved, not to the page.
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Alt text saved.");
      expect(await dialog.getByRole("button", { name: new RegExp(`pick-a-${run}`, "i") }).textContent()).not.toContain("Needs alt text");
      // Then a new one, uploaded inside the browser: it comes back chosen, second. A captions file sent
      // with it (as a drop can) is uploaded but not chosen, and the browser says so.
      await dialog.getByRole("tab", { name: "Upload new" }).click();
      const uploadTab = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(uploadTab.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      const chooser = page.waitForEvent("filechooser");
      await dialog.getByRole("button", { name: "Choose files" }).click();
      await (await chooser).setFiles([
        { name: `pick-b-${run}.png`, mimeType: "image/png", buffer: Buffer.from(await png("#00aa55")) },
        { name: `pick-c-${run}.vtt`, mimeType: "text/vtt", buffer: Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n") },
      ]);
      await dialog.getByLabel(`Alt text for pick-b-${run}.png`).fill("A green square");
      await dialog.getByRole("combobox", { name: "Tags for these files" }).fill("picked");
      await dialog.getByRole("combobox", { name: "Tags for these files" }).press("Enter");
      await dialog.getByRole("button", { name: "Upload 2 files" }).click();
      await dialog.getByText("2 chosen").waitFor();
      await dialog.getByText("Uploaded 2 files. 1 photo chosen. 1 isn't a photo, so it can't be chosen here; it's in the media library.").waitFor();
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      await dialog.getByRole("button", { name: "Use these 2 photos" }).click();
      const added = await page.locator('input[type="hidden"][name="addPhoto"]').evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
      expect(added).toHaveLength(2);
      expect(added[0]).toBe(needsAlt);
      expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Choose photos");
    });
  });
});
