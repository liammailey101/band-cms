import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Every admin list follows one pattern (#254): its primary action in the page header, an empty state
 * in place of the filter bar while there is nothing in it, a bulk bar only once a row is ticked, no
 * Apply or Show buttons while JavaScript runs, and stacked cards with folded filters on phones.
 */
const run = Date.now().toString(36);
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let signedIn: BrowserContext;
let cookie = "";
let artistPath = "";

const gig = (input: Record<string, string>) => ({
  slug: "",
  date: "2099-05-01",
  time: "20:00",
  venue: "Ulster Hall",
  city: "Belfast",
  country: "UK",
  status: "on-sale",
  ticketUrl: "https://tickets.example.com",
  supportActs: "",
  setList: "",
  galleryUrl: "",
  ...input,
});

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  const [name, value] = cookie.split("=");
  signedIn = await browser.newContext();
  await signedIn.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `List pattern ${run}` }, cookie })).headers.location as string;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await browser?.close();
});

describe("the admin list pattern", () => {
  it("shows an empty list's ways in instead of its filter bar", async () => {
    const empty = await send(adminHost, `${artistPath}/gigs`, { cookie });
    expect(empty.body).toContain("No Gigs yet");
    expect(empty.body).toContain("Add your first Gig");
    expect(empty.body).toContain("Import from a spreadsheet");
    expect(empty.body).toContain("Connect Bandsintown");
    expect(empty.body).not.toContain('aria-label="Filter Gigs"');
    expect(empty.body).not.toContain("0 Gigs");
    // Filters that match nothing still show the bar, so they can be changed.
    const filtered = await send(adminHost, `${artistPath}/gigs?q=nowhere`, { cookie });
    expect(filtered.body).toContain('aria-label="Filter Gigs"');
    expect(filtered.body).toContain("No Gigs match these filters.");
  });

  it("moves create forms to their own screens, opened from the header", async () => {
    const news = await send(adminHost, `${artistPath}/news`, { cookie });
    expect(news.body).not.toContain('id="news-title"');
    expect(news.body).toContain(`href="${artistPath}/news/new"`);
    const refused = await send(adminHost, `${artistPath}/news/create`, { method: "POST", form: { title: "" }, cookie });
    expect(refused.headers.location).toContain(`${artistPath}/news/new?`);

    const staff = await send(adminHost, "/midnight-mango/staff", { cookie });
    expect(staff.body).not.toContain('id="invite-email"');
    expect(staff.body).toContain('href="/midnight-mango/staff/new"');
    const home = await send(adminHost, "/midnight-mango", { cookie });
    expect(home.body).not.toContain('id="artist-name"');
    expect(home.body).toContain('href="/midnight-mango/artists/new"');
    const refusedArtist = await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: "" }, cookie });
    expect(refusedArtist.headers.location).toContain("/midnight-mango/artists/new?");
  });

  it("shows the bulk bar only with ticked rows, and keeps them ticked after a cancelled confirm", async () => {
    const ids: string[] = [];
    for (const venue of ["Harp Bar", "Barrowland"]) {
      const created = await send(adminHost, `${artistPath}/gigs/create`, { method: "POST", form: gig({ venue }), cookie });
      ids.push(/gigs\/([0-9a-f-]{36})/.exec(created.headers.location as string)![1]);
    }
    const page = await signedIn.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(admin(`${artistPath}/gigs`));
    // With JavaScript, filters apply as they change: no Apply button.
    await expect.poll(() => page.getByRole("button", { name: "Apply" }).isHidden()).toBe(true);
    const bar = page.locator("form[data-bulk-bar]");
    await expect.poll(() => bar.isHidden()).toBe(true);
    await page.getByLabel(/^Select Harp Bar/).check();
    await expect.poll(() => bar.isVisible()).toBe(true);
    expect(await page.getByRole("status").filter({ hasText: "selected" }).textContent()).toBe("1 selected");
    await bar.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("heading", { name: "Delete 1 Gig?" }).waitFor();
    await page.getByRole("link", { name: "Cancel" }).click();
    await page.waitForURL(/ticked=/);
    await expect.poll(() => page.getByLabel(/^Select Harp Bar/).isChecked()).toBe(true);
    expect(await page.getByLabel(/^Select Barrowland/).isChecked()).toBe(false);
    await page.close();
  });

  it("shows rows as cards and folds the filters on a phone, with no sideways scroll", async () => {
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const [name, value] = cookie.split("=");
    await phone.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
    const page = await phone.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(admin(`${artistPath}/gigs`));
    const filters = page.getByRole("button", { name: "Filters" });
    await filters.waitFor();
    expect(await page.getByLabel("Status", { exact: true }).isVisible()).toBe(false);
    expect(await page.getByLabel("Search venues and cities").isVisible()).toBe(true);
    await filters.click();
    expect(await page.getByLabel("Status", { exact: true }).isVisible()).toBe(true);
    await page.getByLabel("Status", { exact: true }).selectOption("draft");
    await page.waitForURL(/status=draft/);
    await page.getByRole("button", { name: "Filters (1)" }).waitFor();
    // Each row is a card: title first, then its date and status, all inside the window.
    const card = page.locator("tbody tr").first();
    const box = await card.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await phone.close();
  });

  it("still works without JavaScript: Apply, Show and the bulk bar are there", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const [name, value] = cookie.split("=");
    await context.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
    const page = await context.newPage();
    await page.goto(admin(`${artistPath}/gigs`));
    expect(await page.getByRole("button", { name: "Apply" }).isVisible()).toBe(true);
    expect(await page.locator("form[data-bulk-bar]").isVisible()).toBe(true);
    await context.close();
  });
});
