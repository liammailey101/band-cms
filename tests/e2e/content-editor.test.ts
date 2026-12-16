import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOrigin, inBrowser } from "./browser";
import { get, platformDomain, send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/** The Content editor (#255): Publishing panel beside the writing, Preview of the Draft, View on Site, short counters, News tag chips. */
const run = Date.now().toString(36);
const subdomain = `editor-${run}`;
let cookie = "";
let artistPath = "";
let lonelyArtistPath = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

const NEWS_FORM = { slug: "", summary: "A short one.", body: "Draft words only.", coverImage: "", tags: "tour", author: "" };

async function newsPost(onArtist: string, title: string) {
  return ((await post(`${onArtist}/news/create`, { title })).headers.location as string).split("?")[0];
}

describe("content editor", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Editor check ${run}` })).headers.location as string;
    // From the default Wireframes, so it has a Detail layout for each kind of Content.
    await post(`${artistPath}/sites`, { name: subdomain, subdomain });
    lonelyArtistPath = (await post("/midnight-mango/artists", { name: `Editor no Site ${run}` })).headers.location as string;
  });

  afterAll(async () => {
    for (const path of [artistPath, lonelyArtistPath]) if (path) await post(`${path}/remove/confirm`);
  });

  it("previews an item's Draft on its Site, saving it first, without publishing it", async () => {
    const editor = await newsPost(artistPath, `Preview me ${run}`);
    const previewed = await post(`${editor}/preview`, { ...NEWS_FORM, title: `Previewed title ${run}` });
    expect(previewed.status).toBe(303);
    const address = new URL(previewed.headers.location as string);
    expect(address.hostname).toBe(`${subdomain}.${platformDomain}`);
    expect(address.pathname).toMatch(/^\/_preview\/[\w-]+$/);
    const page = await get(address.hostname, address.pathname);
    expect(page.status).toBe(200);
    expect(page.body).toContain(`Previewed title ${run}`);
    expect(page.body).toContain("Draft words only.");
    // Saved to the Draft, still never published: no View on Site, and the Site doesn't list it.
    const screen = await send(adminHost, editor, { cookie });
    expect(screen.body).toContain(`Previewed title ${run}`);
    expect(screen.body).toContain("Never published");
    expect(screen.body).not.toContain("View on Site");

    // Published: View on Site goes to its address on the Site.
    const cover = await uploadReadyPhoto(cookie, artistPath);
    expect((await post(`${editor}/publish`, { ...NEWS_FORM, coverImage: cover, title: `Previewed title ${run}`, goLiveAt: "" })).headers.location).toBe(`${editor}?published=1`);
    const live = await send(adminHost, editor, { cookie });
    const viewOnSite = /href="([^"]+)"[^>]*target="_blank"[^>]*>View on Site/.exec(live.body)?.[1];
    expect(viewOnSite).toBeTruthy();
    const onSite = new URL(viewOnSite!.replaceAll("&amp;", "&"));
    const shown = await get(onSite.hostname, onSite.pathname);
    expect(shown.status).toBe(200);
    expect(shown.body).toContain(`Previewed title ${run}`);
  });

  it("previews the other kinds of Content too", async () => {
    const form = { date: "2027-05-01", time: "", venue: `Preview Hall ${run}`, city: "Derry", country: "UK", status: "on-sale", ticketUrl: "", supportActs: "", setList: "", galleryUrl: "", slug: "" };
    const gig = ((await post(`${artistPath}/gigs/create`, form)).headers.location as string).split("?")[0];
    const previewed = await post(`${gig}/preview`, form);
    const address = new URL(previewed.headers.location as string);
    expect((await get(address.hostname, address.pathname)).body).toContain(`Preview Hall ${run}`);
  });

  it("says why there's no preview when no Site shows that kind of item", async () => {
    const editor = await newsPost(lonelyArtistPath, `No Site ${run}`);
    const refused = await post(`${editor}/preview`, { ...NEWS_FORM, title: `No Site ${run}` });
    expect(refused.headers.location).toBe(`${editor}?error=preview-no-layout`);
    expect((await send(adminHost, `${editor}?error=preview-no-layout`, { cookie })).body).toContain("give one a Detail layout for it");
  });

  it("puts the Publishing panel beside the writing from 1024px and below it on phones; counters near the limit only; tags as chips", async () => {
    const editor = await newsPost(artistPath, `Layout ${run}`);
    await inBrowser(cookie, async (page) => {
      page.setDefaultTimeout(5000);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${adminOrigin()}${editor}`);
      const panel = page.getByRole("complementary", { name: "Publishing" });
      const title = page.getByRole("textbox", { name: "Title", exact: true });
      const [panelBox, titleBox] = [await panel.boundingBox(), await title.boundingBox()];
      expect(panelBox!.x).toBeGreaterThan(titleBox!.x + titleBox!.width);
      // Its actions and the save bar's Preview.
      await panel.getByRole("link", { name: "Delete…" }).waitFor();
      await page.getByRole("button", { name: "Preview (opens in a new tab)" }).waitFor();

      // A title's counter waits until it is within 20% of the limit (120); a summary's always shows.
      expect(await page.locator("#news-title-count").isHidden()).toBe(true);
      expect(await page.locator("#news-summary-count").textContent()).toMatch(/remaining/);
      await title.fill("x".repeat(100));
      await expect.poll(() => page.locator("#news-title-count").textContent()).toBe("You have 20 characters remaining");

      // Tags: type, Enter, a chip; sent as before.
      const tags = page.getByRole("combobox", { name: "Tags" });
      await tags.fill("encore");
      await tags.press("Enter");
      await page.getByRole("button", { name: "Remove tag encore" }).waitFor();
      expect(await page.locator('input[type="hidden"][name="tags"]').inputValue()).toMatch(/^encore,?$/);

      // The toolbar: icons named by words, a tooltip on focus that Escape hides.
      await page.getByRole("textbox", { name: "Text" }).click();
      await page.keyboard.press("Shift+Tab");
      const bold = page.getByRole("button", { name: "Bold", exact: true });
      const tip = bold.locator("span[aria-hidden]").last();
      await expect.poll(() => tip.isVisible()).toBe(true);
      await page.keyboard.press("Escape");
      await expect.poll(() => tip.isVisible()).toBe(false);

      await page.setViewportSize({ width: 390, height: 844 });
      const [phonePanel, phoneTitle] = [await panel.boundingBox(), await title.boundingBox()];
      expect(phonePanel!.y).toBeGreaterThan(phoneTitle!.y);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  });

  it("passes axe on every kind of item, wide and on a phone", async () => {
    const created = async (type: string, form: Record<string, string>) => ((await post(`${artistPath}/${type}/create`, form)).headers.location as string).split("?")[0];
    const screens = [
      await newsPost(artistPath, `Axe news ${run}`),
      await created("gigs", { date: "2027-06-01", venue: `Axe Hall ${run}`, status: "on-sale", country: "UK" }),
      await created("releases", { title: `Axe album ${run}`, type: "album", releaseDate: "1979-05-13" }),
      await created("photo-galleries", { title: `Axe photos ${run}`, date: "1979-12-10" }),
      await created("video-galleries", { title: `Axe videos ${run}`, date: "1979-12-10" }),
      await created("songs", { title: `Axe song ${run}` }),
    ];
    await inBrowser(cookie, async (page) => {
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        for (const screen of screens) {
          expect((await page.goto(`${adminOrigin()}${screen}`))?.status(), screen).toBe(200);
          await page.waitForLoadState("networkidle");
          await page.evaluate(() => window.scrollTo(0, 0));
          const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`), `${screen} at ${width}px`).toEqual([]);
          expect(await page.evaluate(() => document.documentElement.scrollWidth), `${screen} at ${width}px`).toBeLessThanOrEqual(width);
        }
      }
    });
  }, 120_000);
});
