import AxeBuilder from "@axe-core/playwright";
import { eq } from "drizzle-orm";
import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain } from "./http";
import { createArtist } from "@/admin/artists";
import { getDb } from "@/db/client";
import { pages, sites, staff, workspaces } from "@/db/schema";
import { createPreviewLink } from "@/page-builder/page-builder";
import { PREVIEW_PREFIX } from "@/sites/current-site";
import { LEGAL_PATHS } from "@/sites/legal-documents";
import { applyWireframes } from "@/wireframes/apply-wireframes";
import { PAGE_KINDS, PAGE_WIREFRAMES, pageWireframesFor, SITE_WIREFRAMES, type WireframeChoice } from "@/wireframes/wireframes";

/**
 * Every Site wireframe and Page wireframe (ADR 0014) passes WCAG 2.2 AA with
 * Sample content, at desktop and phone width, with no look of its own (the
 * greyscale tokens, no custom CSS); and reflows on a phone without scrolling
 * sideways. The Artist has no Content, so private previews fill every list
 * with Sample content.
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const WIDTHS = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const stamp = Date.now().toString(36);

const kinds = [...new Set(PAGE_WIREFRAMES.map((w) => w.kind))];
/** Round n uses each kind's nth Page wireframe (or its last), so every one is built once. */
const rounds = Math.max(...kinds.map((kind) => pageWireframesFor(kind).length));
const pagesOfRound = (n: number): WireframeChoice["pages"] =>
  kinds.map((kind) => {
    const options = pageWireframesFor(kind);
    return { kind, wireframe: options[Math.min(n, options.length - 1)].id };
  });

/** `status`: the HTTP status the address should answer with (200 when not given). */
type Check = { label: string; url: string; status?: number };
const checks: Check[] = [];

let browser: Browser;
const contexts: Partial<Record<keyof typeof WIDTHS, BrowserContext>> = {};

beforeAll(async () => {
  const db = getDb();
  const [workspace] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
  const [owner] = await db.select({ id: staff.id }).from(staff).where(eq(staff.email, "owner@midnightmango.test"));
  const actor = { id: owner.id, workspaceId: workspace.id, isOwner: true };
  const artist = await createArtist(db, workspace.id, { name: `Zz Wireframes ${stamp}` });

  // Every Site wireframe with each kind's first Page wireframe; then the other Page wireframes on Top bar Sites.
  const builds: { label: string; choice: WireframeChoice; only?: Set<string> }[] = [
    ...SITE_WIREFRAMES.map((site) => ({ label: site.id, choice: { site: site.id, pages: pagesOfRound(0) } })),
    ...Array.from({ length: rounds - 1 }, (_, i) => {
      const pages = pagesOfRound(i + 1);
      const fresh = new Set(pages.filter((p, at) => p.wireframe !== pagesOfRound(0)[at].wireframe).map((p) => p.kind as string));
      return { label: `round-${i + 1}`, choice: { site: "top-bar", pages }, only: fresh };
    }),
  ];
  for (const build of builds) {
    const subdomain = `wf-${build.label}-${stamp}`.slice(0, 63);
    const [site] = await db.insert(sites).values({ artistId: artist.id, name: `Zz Wireframe ${build.label}`, subdomain }).returning({ id: sites.id, name: sites.name });
    await db.transaction((tx) => applyWireframes(tx, site, build.choice, { createdBy: owner.id }));
    const made = await db.select({ id: pages.id, path: pages.path, isFrame: pages.isFrame, detailOf: pages.detailOf }).from(pages).where(eq(pages.siteId, site.id));
    const wireframeOf = (path: string, detailOf: string | null) =>
      build.choice.pages.find((p) => (detailOf ? PAGE_WIREFRAMES.find((w) => w.id === p.wireframe)?.detail?.contentType === detailOf : PAGE_KINDS[p.kind].path === path));
    for (const page of made) {
      if (page.isFrame) continue;
      const kind = page.path === "/" ? "home" : wireframeOf(page.path, page.detailOf)?.kind;
      // Other Site wireframes: their frame around the home Page and one inner Page is enough.
      if (build.label !== "top-bar" && !build.only && !(page.path === "/" || page.path === "/news")) continue;
      if (build.only && !(kind && build.only.has(kind))) continue;
      const token = await createPreviewLink(db, actor, page.id);
      checks.push({ label: `${build.label} ${page.detailOf ? `${page.detailOf} detail` : page.path}`, url: `${baseUrl.protocol}//${subdomain}.${platformDomain}${port}/${PREVIEW_PREFIX}/${token}` });
    }
    // The live Site's generated Legal pages, and its own Page not found at an address it doesn't have.
    if (build.label === "top-bar") {
      const live = `${baseUrl.protocol}//${subdomain}.${platformDomain}${port}`;
      for (const path of Object.values(LEGAL_PATHS)) checks.push({ label: `${build.label} live ${path}`, url: `${live}${path}` });
      checks.push({ label: `${build.label} live 404`, url: `${live}/no-such-page`, status: 404 });
    }
  }

  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  for (const [name, viewport] of Object.entries(WIDTHS)) contexts[name as keyof typeof WIDTHS] = await browser.newContext({ viewport });
}, 180_000);

afterAll(async () => {
  await browser?.close();
});

describe("the Minimal Site wireframe", () => {
  it("keeps its links behind a Menu button on wide screens too, opening over the Page and closing with Escape", async () => {
    const home = checks.find((c) => c.label === "minimal /")!;
    const page = await contexts.desktop!.newPage();
    await page.goto(home.url);
    const menu = page.getByRole("button", { name: "Menu" });
    await menu.waitFor();
    const news = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "News", exact: true });
    await expect(news.isVisible()).resolves.toBe(false);
    await menu.click();
    await expect(news.isVisible()).resolves.toBe(true);
    await page.keyboard.press("Escape");
    await expect(news.isVisible()).resolves.toBe(false);
    await page.close();
  });
});

describe("wireframes with Sample content", () => {
  it("cover every Site wireframe and Page wireframe", () => {
    expect(checks.filter((c) => c.label.endsWith(" /")).length).toBeGreaterThanOrEqual(SITE_WIREFRAMES.length);
  });

  it.each(Object.keys(WIDTHS))("pass axe WCAG 2.2 AA and reflow at %s width", async (width) => {
    const page = await contexts[width as keyof typeof WIDTHS]!.newPage();
    const failures: string[] = [];
    for (const check of checks) {
      const res = await page.goto(check.url);
      if ((res?.status() ?? 500) !== (check.status ?? 200)) {
        failures.push(`${check.label}: HTTP ${res?.status()}`);
        continue;
      }
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
      for (const v of results.violations) failures.push(`${check.label}: ${v.id} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      if (sideways) failures.push(`${check.label}: scrolls sideways`);
    }
    await page.close();
    expect(failures).toEqual([]);
  }, 600_000);
});
