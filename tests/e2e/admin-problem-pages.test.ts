import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { adminOrigin } from "./browser";
import { baseUrl, platformDomain } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Admin Page not found (#253): inside the app shell, themed, with a way back. */
let cookie = "";
let browser: Browser;

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
});

afterAll(async () => {
  await browser?.close();
});

async function signedInPage(theme = "light") {
  const context = await browser.newContext();
  const [name, value] = cookie.split("=");
  await context.addCookies([
    { name, value, domain: adminHost, path: "/midnight-mango" },
    { name: "bc-admin-theme", value: theme, domain: adminHost, path: "/" },
  ]);
  return context.newPage();
}

// Next renders a 404's content in the browser, from the page's own data (the server's HTML holds only
// the error shell: #113), so these checks look at the page once its script has run.
describe("admin Page not found", () => {
  it.each([
    ["an address no screen has", "/midnight-mango/no-such-screen/here"],
    ["a screen for something that isn't there", "/midnight-mango/artists/00000000-0000-4000-8000-000000000000"],
  ])("shows %s inside the app shell, with the Overview and Get help", async (_, path) => {
    const page = await signedInPage();
    const res = await page.goto(`${adminOrigin()}${path}`);
    expect(res?.status()).toBe(404);
    await page.getByRole("heading", { level: 1, name: "Page not found" }).waitFor();
    expect(await page.title()).toContain("Page not found");
    // The shell's sidebar is there, and the page links back to the Overview and to Get help from here.
    expect(await page.getByRole("navigation", { name: "Admin" }).count()).toBe(1);
    expect(await page.getByRole("link", { name: "Go to the Overview" }).getAttribute("href")).toBe("/midnight-mango");
    const help = page.getByRole("main").getByRole("link", { name: "Get help" });
    expect(await help.getAttribute("href")).toBe(`/midnight-mango/help?from=${encodeURIComponent(path)}`);
    await page.context().close();
  });

  it.each(["light", "dark"])("passes the accessibility checks in the %s theme", async (theme) => {
    const page = await signedInPage(theme);
    await page.goto(`${adminOrigin()}/midnight-mango/no-such-screen`);
    await page.getByRole("heading", { level: 1, name: "Page not found" }).waitFor();
    expect(await page.locator("[data-theme]").first().getAttribute("data-theme")).toBe(theme);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    await page.context().close();
  });

  it.each(["light", "dark"])(
    "shows a Workspace address that doesn't exist in the admin's %s look, outside any shell",
    async (theme) => {
      const page = await signedInPage(theme);
      const res = await page.goto(`${adminOrigin()}/no-such-workspace-${Date.now().toString(36)}`);
      expect(res?.status()).toBe(404);
      await page.getByRole("heading", { level: 1, name: "Page not found" }).waitFor();
      const background = await page.evaluate(() => getComputedStyle(document.querySelector("[data-theme]")!).backgroundColor);
      expect(background).not.toBe("rgba(0, 0, 0, 0)");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      await page.context().close();
    },
  );

  it("sends someone signed out to sign in, rather than telling them what isn't there", async () => {
    const page = await browser.newPage();
    await page.goto(`${adminOrigin()}/midnight-mango/no-such-screen`);
    expect(new URL(page.url()).pathname).toBe("/midnight-mango/sign-in");
    await page.context().close();
  });
});
