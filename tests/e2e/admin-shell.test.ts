import AxeBuilder from "@axe-core/playwright";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The admin app shell (issue #58): sidebar navigation, Artist switcher, theme choice and the phone menu, in a real browser. */
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let context: BrowserContext;
let undertonesId = "";

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  const cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  const [name, value] = cookie.split("=");
  context = await browser.newContext();
  await context.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
  const home = await send(adminHost, "/midnight-mango", { cookie });
  undertonesId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})"[^>]*>The Undertones</.exec(home.body)![1];
});

afterAll(async () => {
  await browser?.close();
});

describe("admin app shell", () => {
  it("marks the screen in the sidebar and the breadcrumb, with the Artist's Site and Content groups", async () => {
    const page = await context.newPage();
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/gigs`));
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.getByRole("link", { name: "Gigs" }).getAttribute("aria-current")).resolves.toBe("page");
    await expect(nav.getByRole("list", { name: "Site" }).getByRole("link", { name: "Theme" }).count()).resolves.toBe(1);
    await expect(nav.getByRole("list", { name: "Workspace" }).getByRole("link", { name: "Staff and roles" }).count()).resolves.toBe(1);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("listitem").allTextContents()).resolves.toEqual(["Midnight Mango", "/The Undertones", "/Gigs"]);
    await page.close();
  });

  it("switches Artist from the sidebar, closing with Escape back on its button", async () => {
    const page = await context.newPage();
    await page.goto(admin("/midnight-mango"));
    const switcher = page.getByRole("button", { name: /^Artist: / });
    await switcher.click();
    await expect(switcher.getAttribute("aria-expanded")).resolves.toBe("true");
    await expect(page.getByRole("list", { name: "Switch Artist" }).getByRole("link", { name: "The Undertones" }).isVisible()).resolves.toBe(true);
    await page.keyboard.press("Escape");
    await expect(switcher.getAttribute("aria-expanded")).resolves.toBe("false");
    await expect(switcher.evaluate((el) => el === document.activeElement)).resolves.toBe(true);
    await page.close();
  });

  it("follows the device's dark setting by default, with no WCAG AA failures", async () => {
    const dark = await browser.newContext({ colorScheme: "dark" });
    await dark.addCookies(await context.cookies());
    const page = await dark.newPage();
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/gigs`));
    await expect(page.evaluate(() => getComputedStyle(document.querySelector("main")!.parentElement!).backgroundColor)).resolves.not.toBe("rgb(247, 247, 245)");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await dark.close();
  });

  it("remembers a Dark theme chosen in the staff menu, and goes back to System", async () => {
    const page = await (await browser.newContext()).newPage();
    await page.context().addCookies(await context.cookies());
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/news`));
    await page.getByRole("button", { name: /Signed in as owner@midnightmango\.test/ }).click();
    await page.getByRole("button", { name: "Dark" }).click();
    await page.waitForURL((url) => url.pathname === `/midnight-mango/artists/${undertonesId}/news`);
    await expect(page.locator("[data-theme]").first().getAttribute("data-theme")).resolves.toBe("dark");
    await page.getByRole("button", { name: /Signed in as/ }).click();
    await expect(page.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed")).resolves.toBe("true");
    await page.getByRole("button", { name: "System" }).click();
    await page.waitForLoadState();
    await expect(page.locator("[data-theme]").first().getAttribute("data-theme")).resolves.toBe("system");
    await page.context().close();
  });

  it("opens the sidebar from the Menu button on a 320px phone, and Escape closes it back on the button", async () => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/gigs`));
    const nav = page.getByRole("navigation", { name: "Admin" });
    await expect(nav.isVisible()).resolves.toBe(false);
    const menu = page.getByRole("button", { name: "Menu", exact: true });
    await menu.click();
    await expect(nav.isVisible()).resolves.toBe(true);
    await expect(menu.getAttribute("aria-expanded")).resolves.toBe("true");
    // A modal over an inert page: Tab stays inside it, and axe finds nothing.
    await expect(page.getByRole("dialog", { name: "Menu" }).isVisible()).resolves.toBe(true);
    // Past the last item focus may leave for the browser's own controls (the body), then comes back round; it never reaches the page behind.
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const where = await page.evaluate(() => (document.activeElement?.closest("#admin-sidebar") ? "sidebar" : document.activeElement === document.body ? "browser" : "page"));
      expect(where, `after ${i + 1} presses of Tab`).not.toBe("page");
    }
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    // No sideways scrolling at 320px (WCAG 1.4.10 Reflow).
    await expect(page.evaluate(() => document.documentElement.scrollWidth)).resolves.toBeLessThanOrEqual(320);
    await page.keyboard.press("Escape");
    await expect(nav.isVisible()).resolves.toBe(false);
    await expect(menu.evaluate((el) => el === document.activeElement)).resolves.toBe(true);
    await page.close();
  });
});
