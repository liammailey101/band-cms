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
    await expect(nav.getByRole("list", { name: "Site" }).getByRole("link", { name: "Look" }).count()).resolves.toBe(1);
    await expect(nav.getByRole("list", { name: "Workspace" }).getByRole("link", { name: "Staff and roles" }).count()).resolves.toBe(1);
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("listitem").allTextContents()).resolves.toEqual(["Midnight Mango", "/Artist: The Undertones", "/Gigs"]);
    await page.close();
  });

  it("closes a group from its heading and remembers it, keeping the current screen's group open (#256)", async () => {
    const page = await context.newPage();
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/gigs`));
    const nav = page.getByRole("navigation", { name: "Admin" });
    const fanClub = nav.getByRole("button", { name: "Fan club" });
    await expect(fanClub.getAttribute("aria-expanded")).resolves.toBe("true");
    await fanClub.click();
    await expect(fanClub.getAttribute("aria-expanded")).resolves.toBe("false");
    await expect(nav.getByRole("link", { name: "Fans", exact: true }).isVisible()).resolves.toBe(false);
    // The group holding the current screen has no button: it can't be closed.
    await expect(nav.getByRole("button", { name: "Content" }).count()).resolves.toBe(0);
    await page.reload();
    await expect(nav.getByRole("button", { name: "Fan club" }).getAttribute("aria-expanded")).resolves.toBe("false");
    // Opening Fans makes its group current, so it shows open.
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/fans`));
    await expect(nav.getByRole("link", { name: "Fans", exact: true }).getAttribute("aria-current")).resolves.toBe("page");
    await page.evaluate(() => window.localStorage.removeItem("bc-admin-nav-closed"));
    await page.close();
  });

  it("shows Design with AI as its own item, and on phones a link up in place of the breadcrumb", async () => {
    const page = await context.newPage();
    await page.goto(admin(`/midnight-mango/artists/${undertonesId}/gigs`));
    const design = page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Design with AI" });
    await design.click();
    await page.waitForURL(/\/design$/);
    // The shell is drawn again for the new screen once the link has been followed.
    await expect.poll(() => design.getAttribute("aria-current")).toBe("page");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect.poll(() => crumbs.getByRole("listitem").allTextContents()).toEqual(expect.arrayContaining([expect.stringMatching(/^\/Site: /), "/Design with AI"]));
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(crumbs.isVisible()).resolves.toBe(false);
    await expect(page.getByRole("link", { name: /^Back to Site: / }).isVisible()).resolves.toBe(true);
    await page.close();
  });

  it("reaches every Site of an Artist from the Site switcher, keeping to the same screen", async () => {
    const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    const artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Two Sites ${Date.now().toString(36)}` }, cookie })).headers.location as string;
    const run = Date.now().toString(36);
    for (const name of ["first", "second"]) await send(adminHost, `${artistPath}/sites`, { method: "POST", form: { name: `${name} ${run}`, subdomain: `shell-${name}-${run}` }, cookie });
    const page = await context.newPage();
    await page.goto(admin(`${artistPath}/news`));
    await page.getByRole("navigation", { name: "Admin" }).getByRole("link", { name: "Look" }).click();
    await page.waitForURL(/\/look$/);
    const switcher = page.getByRole("button", { name: `Site: first ${run}` });
    await switcher.click();
    await page.getByRole("list", { name: "Switch Site" }).getByRole("link", { name: `second ${run}` }).click();
    await page.getByRole("button", { name: `Site: second ${run}` }).waitFor();
    expect(new URL(page.url()).pathname).toMatch(/\/sites\/[0-9a-f-]{36}\/look$/);
    await page.close();
    await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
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
