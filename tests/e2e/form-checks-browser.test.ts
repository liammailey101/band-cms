import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Admin forms check themselves in the browser with the same rules as the server: a field as you
 * leave it, the whole form when sent (held back, with an error summary that takes focus), and a
 * counter as you type.
 */
const run = Date.now().toString(36);
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let signedIn: BrowserContext;
let cookie = "";
let artistPath = "";

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  const [name, value] = cookie.split("=");
  signedIn = await browser.newContext();
  await signedIn.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Form checks ${run}` }, cookie })).headers.location as string;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await browser?.close();
});

describe("admin form checks in the browser", () => {
  it("holds back a form with problems, lists them all in a summary that takes focus, and links each to its field", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin(`${artistPath}/gigs/new`));
    await page.getByLabel("Date").fill("2099-05-01");
    await page.getByLabel("Ticket link").fill("http://tickets.example");
    let posted = false;
    page.on("request", (request) => {
      if (request.method() === "POST") posted = true;
    });
    await page.getByRole("button", { name: "Save draft" }).click();

    const summary = page.locator("[data-error-summary]");
    await summary.waitFor({ timeout: 5000 });
    expect(posted).toBe(false);
    expect(await summary.getByRole("link").allTextContents()).toEqual(["Enter the venue.", "Enter a full web address starting https://, such as https://tickets.example.com/gig."]);
    expect(await page.evaluate(() => document.activeElement?.hasAttribute("data-error-summary"))).toBe(true);
    expect(await page.title()).toMatch(/^Error: /);
    expect(await page.getByLabel("Venue").getAttribute("aria-invalid")).toBe("true");

    await summary.getByRole("link", { name: "Enter the venue." }).click();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("gig-venue");

    // Corrected, the field's mark goes as you type; sent again, the form goes through.
    await page.getByLabel("Venue").fill("Ulster Hall");
    expect(await page.getByLabel("Venue").getAttribute("aria-invalid")).toBeNull();
    await page.getByLabel("Ticket link").fill("tickets.example/ulster");
    await page.getByRole("button", { name: "Save draft" }).click();
    await page.waitForURL((url) => /\/gigs\/[0-9a-f-]{36}$/.test(url.pathname), { timeout: 10_000 });
    expect(await page.getByLabel("Ticket link").inputValue()).toBe("https://tickets.example/ulster");
    await page.close();
  });

  it("checks a field as you leave it, and counts down to its limit", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin(`${artistPath}/gigs/new`));
    const venue = page.getByLabel("Venue");
    await venue.fill("x".repeat(201));
    expect(await page.locator("#gig-venue-count").textContent()).toBe("You have 1 character too many");
    await venue.blur();
    expect(await page.locator("#gig-venue-error").textContent()).toBe("Names must be 200 characters or fewer.");
    expect(await page.locator("[data-error-summary]").count()).toBe(0);

    await page.getByLabel("Date").fill("2099-05-01");
    await page.getByLabel("Date").blur();
    expect(await page.locator("#gig-date-warning").textContent()).toBe("This date is more than 2 years away. Are you sure?");
    await page.close();
  });
});
