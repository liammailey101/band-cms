import sharp from "sharp";
import { log } from "../observability/log";
import { leadsToPublicAddresses, systemLookup, type Lookup } from "./public-address";

/**
 * Screenshots of a reference site for the AI site creator (#209), taken by
 * Band CMS's own server browser at desktop and phone widths. Only the
 * pictures go on to the model, never the page's text or code.
 *
 * Local dev and tests use Playwright's Chromium. Production needs a browser
 * runtime on the host (noted for the hosting work); without one every capture
 * fails and the Designer is asked for screenshots instead.
 */

/** A picture of a reference site: captured at a width, or uploaded by the Designer. */
export type ReferenceShot = { view: "desktop" | "phone" | "upload"; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif"; bytes: Uint8Array };

/** Why a site could not be captured, for the log and the Designer's message. */
export type CaptureFailure = "not-public" | "unreachable" | "timed-out" | "too-big" | "no-browser";

export type CaptureResult = { ok: true; shots: ReferenceShot[] } | { ok: false; reason: CaptureFailure };

export interface SiteCapture {
  capture(url: URL): Promise<CaptureResult>;
}

/** The longest a whole capture (both widths) may take. */
export const CAPTURE_TIMEOUT_MS = 30_000;
/** The most a page and everything it loads may come to, across both widths. */
export const CAPTURE_MAX_BYTES = 25 * 1024 * 1024;

/** Each width captured: the viewport in CSS pixels, and how much of the page (from the top) to keep. */
const VIEWS = [
  { view: "desktop", viewport: { width: 1280, height: 800 }, scale: 1, mobile: false, maxHeight: 2400 },
  { view: "phone", viewport: { width: 390, height: 844 }, scale: 2, mobile: true, maxHeight: 1200 },
] as const;

/** Whether a request may leave the browser: http(s) to public addresses, or data held in the page itself. */
function requestAllowed(url: URL, publicHost: (url: URL) => Promise<boolean>) {
  if (url.protocol === "data:" || url.protocol === "blob:") return Promise.resolve(true);
  return publicHost(url);
}

/**
 * Captures with Chromium through playwright-core. Every request the page makes
 * (redirects, pictures, scripts, sockets) is checked to lead only to public
 * addresses, and their bodies are counted against the size limit.
 */
export function browserSiteCapture(options: { lookup?: Lookup; launchArgs?: string[]; executablePath?: string } = {}): SiteCapture {
  const lookup = options.lookup ?? systemLookup;
  return {
    async capture(url) {
      const checked = new Map<string, Promise<boolean>>();
      const publicHost = (target: URL) => {
        const key = `${target.protocol}//${target.hostname}`;
        if (!checked.has(key)) checked.set(key, leadsToPublicAddresses(target, lookup));
        return checked.get(key)!;
      };
      if (!(await publicHost(url))) return { ok: false, reason: "not-public" };

      let playwright: typeof import("playwright-core");
      try {
        playwright = await import("playwright-core");
      } catch {
        log.error("design.capture_browser_missing", {});
        return { ok: false, reason: "no-browser" };
      }
      let browser: import("playwright-core").Browser;
      try {
        browser = await playwright.chromium.launch({ executablePath: options.executablePath ?? (process.env.CAPTURE_BROWSER_PATH || undefined), args: options.launchArgs });
      } catch (error) {
        log.error("design.capture_browser_missing", { errorName: error instanceof Error ? error.name : "unknown" });
        return { ok: false, reason: "no-browser" };
      }

      let bytes = 0;
      let tooBig = false;
      const timer = new Promise<CaptureResult>((resolve) => setTimeout(() => resolve({ ok: false, reason: "timed-out" }), CAPTURE_TIMEOUT_MS).unref());
      const work = (async (): Promise<CaptureResult> => {
        const shots: ReferenceShot[] = [];
        for (const view of VIEWS) {
          const context = await browser.newContext({
            viewport: view.viewport,
            deviceScaleFactor: view.scale,
            isMobile: view.mobile,
            hasTouch: view.mobile,
            serviceWorkers: "block",
            acceptDownloads: false,
          });
          await context.route("**/*", async (route) => {
            const target = new URL(route.request().url());
            if (tooBig || !(await requestAllowed(target, publicHost))) return route.abort("blockedbyclient");
            if (target.protocol === "data:" || target.protocol === "blob:") return route.continue();
            try {
              // Fetched here without following redirects: the browser follows them, so each hop is checked too.
              const response = await route.fetch({ maxRedirects: 0, timeout: CAPTURE_TIMEOUT_MS });
              // A redirect is checked here as well: the browser does not route the hop it follows.
              const location = response.status() >= 300 && response.status() < 400 ? response.headers()["location"] : undefined;
              if (location !== undefined && !(await requestAllowed(new URL(location, target), publicHost))) return route.abort("blockedbyclient");
              const body = await response.body();
              bytes += body.length;
              if (bytes > CAPTURE_MAX_BYTES) {
                tooBig = true;
                return route.abort("blockedbyclient");
              }
              return route.fulfill({ response, body });
            } catch {
              return route.abort("failed").catch(() => undefined);
            }
          });
          await context.routeWebSocket(/.*/, async (socket) => {
            if (await publicHost(new URL(socket.url().replace(/^ws/, "http")))) socket.connectToServer();
            else await socket.close();
          });
          const page = await context.newPage();
          const response = await page.goto(url.href, { waitUntil: "domcontentloaded", timeout: CAPTURE_TIMEOUT_MS / 2 }).catch(() => null);
          if (tooBig) return { ok: false, reason: "too-big" };
          if (!response || !response.ok()) return { ok: false, reason: "unreachable" };
          await page.waitForLoadState("load", { timeout: 5_000 }).catch(() => undefined);
          await page.waitForTimeout(1_000);
          if (tooBig) return { ok: false, reason: "too-big" };
          const height = await page.evaluate(() => document.documentElement.scrollHeight).catch(() => view.viewport.height);
          const picture = await page.screenshot({
            type: "jpeg",
            quality: 75,
            fullPage: true,
            clip: { x: 0, y: 0, width: view.viewport.width, height: Math.max(view.viewport.height, Math.min(height, view.maxHeight)) },
            timeout: 10_000,
          });
          shots.push({ view: view.view, mediaType: "image/jpeg", bytes: new Uint8Array(picture) });
          await context.close();
        }
        return { ok: true, shots };
      })().catch((): CaptureResult => ({ ok: false, reason: "unreachable" }));
      try {
        return await Promise.race([work, timer]);
      } finally {
        await browser.close().catch(() => undefined);
      }
    },
  };
}

/**
 * For tests and offline dev (AI_DESIGN_MODEL=stand-in): plain pictures, no
 * network. A host starting "blocked." stands for a site that turns automated
 * visits away.
 */
export const standInSiteCapture: SiteCapture = {
  async capture(url) {
    if (url.hostname.startsWith("blocked.")) return { ok: false, reason: "unreachable" };
    const picture = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: "#5b6470" } }).jpeg().toBuffer();
    return {
      ok: true,
      shots: [
        { view: "desktop", mediaType: "image/jpeg", bytes: new Uint8Array(await picture(1280, 800)) },
        { view: "phone", mediaType: "image/jpeg", bytes: new Uint8Array(await picture(780, 1688)) },
      ],
    };
  },
};

/** The capture this copy of Band CMS uses: the stand-in where the stand-in model is set, Chromium otherwise. */
export function configuredSiteCapture(): SiteCapture {
  return process.env.AI_DESIGN_MODEL === "stand-in" ? standInSiteCapture : browserSiteCapture();
}
