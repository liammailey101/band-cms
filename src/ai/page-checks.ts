import type { A11yFailure } from "../db/schema";
import { log } from "../observability/log";

/**
 * The accessibility check run on a Site after each Design with AI step
 * (#213): Band CMS's own server browser opens each Page, at desktop and
 * phone width, and runs axe with the WCAG 2.2 AA rules the admin tests use.
 * The Pages are Band CMS's own (a signed drafts preview), so only the Site's
 * own address is loaded; anything from elsewhere (web fonts, players) is
 * left out, which doesn't change what is checked.
 *
 * Local dev and tests use Playwright's Chromium; production needs a browser
 * on the host, as for capturing reference sites (#2, CAPTURE_BROWSER_PATH).
 */

/** The axe rule sets checked: WCAG 2.0, 2.1 and 2.2, levels A and AA (as tests/e2e/accessibility.test.ts). */
export const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

export type CheckView = A11yFailure["view"];

/** The widths each Page is checked at. */
export const CHECK_VIEWS: readonly { view: CheckView; width: number; height: number }[] = [
  { view: "desktop", width: 1280, height: 800 },
  { view: "phone", width: 390, height: 844 },
];

export type { A11yFailure };

export type CheckResult = { ok: true; failures: A11yFailure[] } | { ok: false; reason: "no-browser" | "unreachable" };

/** A Page to check: its address on the Site, and where the server browser loads it. */
export type PageToCheck = { path: string; url: string };

export interface PageChecker {
  check(pages: PageToCheck[]): Promise<CheckResult>;
}

/** The longest one Page may take to load. */
const PAGE_TIMEOUT_MS = 20_000;

/** The preview's own note is Band CMS's, not the design's. */
const LEFT_OUT = [".bc-preview-note"];

type AxeNode = { html: string; target: unknown[]; any: { message?: string }[]; all: { message?: string }[]; none: { message?: string }[]; failureSummary?: string };
type AxeViolation = { id: string; impact?: string | null; help: string; nodes: AxeNode[] };

/** A place on the Page as the Designer and creator know it: its first published class name if it has one. */
function placeOf(node: AxeNode) {
  const classes = /\bclass="([^"]*)"/.exec(node.html)?.[1]?.split(/\s+/).filter(Boolean) ?? [];
  const named = classes.find((c) => c.startsWith("c-") || c.startsWith("bc-")) ?? classes[0];
  return named ? `.${named}` : node.target.map(String).join(" ");
}

function detailOf(node: AxeNode) {
  const message = [...node.any, ...node.all, ...node.none].map((c) => c.message).find(Boolean);
  return (message ?? node.failureSummary ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
}

/** The checker that uses a real browser on this server; with `sendNamesTo`, every host name the browser looks up leads there. */
export function browserPageChecker(options: { sendNamesTo?: string } = {}): PageChecker {
  return {
    async check(pages) {
      const playwright = await import("playwright-core").catch(() => null);
      const { source } = await import("axe-core");
      if (!playwright) return { ok: false, reason: "no-browser" };
      const browser = await playwright.chromium
        .launch({
          executablePath: process.env.CAPTURE_BROWSER_PATH || undefined,
          timeout: 15_000,
          args: options.sendNamesTo ? [`--host-resolver-rules=MAP * ${options.sendNamesTo}`] : [],
        }).catch((error: unknown) => {
        log.error("design.check_browser_missing", { errorName: error instanceof Error ? error.name : "unknown" });
        return null;
      });
      if (!browser) return { ok: false, reason: "no-browser" };
      try {
        const failures: A11yFailure[] = [];
        for (const { view, width, height } of CHECK_VIEWS) {
          const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: false });
          try {
            const own = new Set(pages.map((p) => new URL(p.url).origin));
            await context.route("**/*", (route) => (own.has(new URL(route.request().url()).origin) ? route.continue() : route.abort("blockedbyclient")));
            for (const { path, url } of pages) {
              const page = await context.newPage();
              const response = await page.goto(url, { waitUntil: "load", timeout: PAGE_TIMEOUT_MS }).catch(() => null);
              if (!response || !response.ok()) {
                log.warn("design.check_page_unreachable", { path, status: response?.status() ?? null });
                return { ok: false, reason: "unreachable" };
              }
              await page.addScriptTag({ content: source });
              const violations = await page.evaluate(
                async ({ tags, exclude }) => {
                  const axe = (window as unknown as { axe: { run: (context: unknown, options: unknown) => Promise<{ violations: AxeViolation[] }> } }).axe;
                  const results = await axe.run({ include: [["html"]], exclude: exclude.map((s) => [s]) }, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] });
                  return results.violations.map((v) => ({ id: v.id, impact: v.impact ?? null, help: v.help, nodes: v.nodes.map((n) => ({ html: n.html, target: n.target, any: n.any, all: n.all, none: n.none, failureSummary: n.failureSummary })) }));
                },
                { tags: WCAG_TAGS, exclude: LEFT_OUT },
              );
              for (const violation of violations) {
                failures.push({
                  path,
                  view,
                  rule: violation.id,
                  impact: violation.impact,
                  help: violation.help,
                  count: violation.nodes.length,
                  example: placeOf(violation.nodes[0]),
                  detail: detailOf(violation.nodes[0]),
                });
              }
              await page.close();
            }
          } finally {
            await context.close();
          }
        }
        // Each Page's desktop and phone failures together.
        const order = new Map(pages.map((p, i) => [p.path, i]));
        return { ok: true, failures: failures.sort((a, b) => order.get(a.path)! - order.get(b.path)!) };
      } catch (error) {
        // A Page that broke axe, or a browser that died part way, is a check that didn't run.
        log.warn("design.check_broke", { errorName: error instanceof Error ? error.name : "unknown" });
        return { ok: false, reason: "unreachable" };
      } finally {
        await browser.close().catch(() => undefined);
      }
    },
  };
}

/** The checker this copy of Band CMS uses. */
export function configuredPageChecker(options: { sendNamesTo?: string } = {}): PageChecker {
  return browserPageChecker(options);
}

/** What a rule means, for the Designer; rules not here use axe's own summary. */
const PLAIN_RULES: Record<string, string> = {
  "color-contrast": "text doesn't stand out enough from its background",
  "link-in-text-block": "links in text can only be told apart by their colour",
  "target-size": "something to tap or click is too small or too close to another",
  "image-alt": "a picture has no text alternative",
  "link-name": "a link has no text saying where it goes",
  "button-name": "a button has no text saying what it does",
  "meta-viewport": "the page stops people zooming in",
  "scrollable-region-focusable": "a part that scrolls can't be reached with the keyboard",
  "nested-interactive": "something clickable is inside something else clickable",
  "aria-hidden-focus": "something hidden from screen readers can still be reached with the keyboard",
};

/** A Page by its address: "Home page" for /, otherwise its last part. */
function pageName(path: string) {
  const last = path.split("/").filter(Boolean).at(-1);
  if (!last) return "Home page";
  const words = decodeURIComponent(last).replace(/[-_]+/g, " ");
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} page`;
}

/** One failure in plain words, for the Designer's list. */
export function plainFailure(failure: A11yFailure) {
  const help = PLAIN_RULES[failure.rule] ?? `${failure.help.charAt(0).toLowerCase()}${failure.help.slice(1)}`;
  const places = failure.count === 1 ? "1 place" : `${failure.count} places`;
  return `${pageName(failure.path)} (${failure.path}), at ${failure.view} width: ${help}, in ${places}, such as ${failure.example}.`;
}

/** The failures as the creator is told them, to fix in its next answer. */
export function failuresProblem(failures: A11yFailure[]) {
  const width = (view: CheckView) => CHECK_VIEWS.find((v) => v.view === view)!.width;
  const lines = failures.map(
    (f) => `- ${f.path} at ${f.view} width (${width(f.view)}px): ${f.rule} (${f.help}), ${f.count} ${f.count === 1 ? "place" : "places"}, such as ${f.example}. ${f.detail}`,
  );
  return [
    "with your answer in place, the Site fails these WCAG 2.2 AA accessibility checks (axe, with Sample content shown where the Artist has none):",
    ...lines,
    "Give your whole answer again for the Site as it was before it, still carrying out the Designer's suggestion, with every one of these fixed (in the CSS or the settings).",
  ].join("\n");
}
