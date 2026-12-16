import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Every admin list has the same filter bar: search as you type, Status, its own filters and Sort,
 * chips for the filters in use, all kept in the address. It still works as a plain form without JavaScript.
 */
const run = Date.now().toString(36);
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let signedIn: BrowserContext;
let cookie = "";
let artistPath = "";
let gigsPath = "";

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
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `List filters ${run}` }, cookie })).headers.location as string;
  gigsPath = `${artistPath}/gigs`;
  for (const input of <Record<string, string>[]>[
    { date: "2097-05-01", venue: "Harp Bar" },
    { date: "2098-05-01", venue: "Ulster Hall" },
    { date: "2099-05-01", venue: "Barrowland", city: "Glasgow" },
  ]) {
    const created = await send(adminHost, `${gigsPath}/create`, { method: "POST", form: gig(input), cookie });
    if (input.venue === "Harp Bar") await send(adminHost, `${(created.headers.location as string).split("?")[0]}/publish`, { method: "POST", form: gig(input), cookie });
  }
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await browser?.close();
});

const shownVenues = (body: string) => [...body.matchAll(/>((?:Harp Bar|Ulster Hall|Barrowland), [A-Za-z]+)</g)].map((m) => m[1]);

describe("the admin list filter bar", () => {
  it("reads search, status and sort from the address, with a chip for each filter in use", async () => {
    const list = await send(adminHost, `${gigsPath}?q=glasgow`, { cookie });
    expect(shownVenues(list.body)).toEqual(["Barrowland, Glasgow"]);
    expect(list.body).toContain("1 Gig match");
    expect(list.body).toContain("Search: glasgow");

    const oldest = await send(adminHost, `${gigsPath}?status=draft&sort=oldest`, { cookie });
    expect(shownVenues(oldest.body)).toEqual(["Ulster Hall, Belfast", "Barrowland, Glasgow"]);
    expect(oldest.body).toContain("Status: Draft");

    // Settings the list doesn't have, or values it doesn't know, are ignored rather than refused.
    const odd = await send(adminHost, `${gigsPath}?status=sideways&year=79&colour=red`, { cookie });
    expect(shownVenues(odd.body)).toHaveLength(3);
    expect(odd.body).not.toContain("Clear all");
  });

  it("follows typing and menus in the address, announces the count, and keeps it all through Back", async () => {
    const page = await signedIn.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(admin(gigsPath));
    await page.getByLabel("Search venues and cities").fill("glas");
    await page.waitForURL(/\?q=glas$/, { timeout: 5000 });
    await expect.poll(() => page.getByRole("status").filter({ hasText: "match" }).textContent()).toBe("1 Gig match");
    // Focus stays in the search box, so typing carries on.
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("gigs-q");

    await page.getByLabel("Search venues and cities").fill("");
    await page.waitForURL((url) => !url.search, { timeout: 5000 });
    await page.getByLabel("Status", { exact: true }).selectOption("draft");
    await page.waitForURL(/\?status=draft$/, { timeout: 5000 });
    await page.getByLabel("Sort").selectOption("oldest");
    await page.waitForURL(/\?status=draft&sort=oldest$/, { timeout: 5000 });
    await expect.poll(async () => (await page.locator("tbody tr").allTextContents()).length).toBe(2);

    await page.getByRole("link", { name: "Status: Draft, remove this filter" }).click();
    await page.waitForURL(/\?sort=oldest$/, { timeout: 5000 });
    // The chip went with focus on it, so focus moves to the bar's first field; the Status menu follows.
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("gigs-q");
    await expect.poll(() => page.getByLabel("Status", { exact: true }).inputValue()).toBe("");
    await page.goBack();
    await page.waitForURL(/\?status=draft&sort=oldest$/, { timeout: 5000 });
    await expect.poll(() => page.getByLabel("Status", { exact: true }).inputValue()).toBe("draft");

    // Clear all takes every filter away, and the fields follow; Back returns to the menu choice before it.
    await page.getByRole("link", { name: "Clear all" }).click();
    await page.waitForURL(/\?sort=oldest$/, { timeout: 5000 });
    await expect.poll(() => page.getByLabel("Status", { exact: true }).inputValue()).toBe("");
    expect(await page.getByLabel("Sort").inputValue()).toBe("oldest");
    await page.goBack();
    await page.goBack();
    await page.waitForURL(/\?status=draft$/, { timeout: 5000 });
    await expect.poll(() => page.getByLabel("Sort").inputValue()).toBe("newest");
    await page.close();
  });

  it("works as a plain form without JavaScript", async () => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const [name, value] = cookie.split("=");
    await context.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
    const page = await context.newPage();
    await page.goto(admin(gigsPath));
    await page.getByLabel("Year").fill("2097");
    await page.getByRole("button", { name: "Apply" }).click();
    await page.waitForURL(/year=2097/, { timeout: 5000 });
    expect(shownVenues(await page.content())).toEqual(["Harp Bar, Belfast"]);
    await context.close();
  });
});
