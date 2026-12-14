import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import sharp from "sharp";
import { log } from "../observability/log";
import { isPublicIp, systemLookup, type Lookup } from "./public-address";

/**
 * Screenshots of a reference site for the AI site creator (#209), taken by
 * Band CMS's own server browser at desktop and phone widths. Only the
 * pictures go on to the model, never the page's text or code.
 *
 * The browser itself reaches nothing: every request it makes is fetched by
 * Band CMS, which checks the address each connection actually goes to (so a
 * name can't pass the check and then lead somewhere private), follows
 * redirects itself, hop by hop, and stops reading at the size limit. Anything
 * the browser tries outside that (sockets, WebRTC, preconnects) meets a dead
 * proxy.
 *
 * Local dev and tests use Playwright's Chromium. Production needs a browser
 * runtime on the host (noted for the hosting work, #2); without one every
 * capture fails and the Designer is asked for screenshots instead.
 */

type PictureType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

/** A picture of a reference site: captured at a width, or uploaded by the Designer. */
export type ReferenceShot = { view: "desktop" | "phone" | "upload"; mediaType: PictureType; bytes: Uint8Array };

/** Why a site could not be captured, for the log. */
export type CaptureFailure = "not-public" | "unreachable" | "timed-out" | "too-big" | "no-browser";

export type CaptureResult = { ok: true; shots: ReferenceShot[] } | { ok: false; reason: CaptureFailure };

export interface SiteCapture {
  capture(url: URL): Promise<CaptureResult>;
}

/** The longest a whole capture (both widths) may take. */
export const CAPTURE_TIMEOUT_MS = 30_000;
/** The most a page and everything it loads may come to, across both widths. */
export const CAPTURE_MAX_BYTES = 25 * 1024 * 1024;
const MAX_REDIRECTS = 5;
/** Nothing listens here: whatever the browser sends past the routing goes nowhere. */
const DEAD_PROXY = "http://127.0.0.1:9";

/** Each width captured: the viewport in CSS pixels, and how much of the page (from the top) to keep. */
const VIEWS = [
  { view: "desktop", viewport: { width: 1280, height: 800 }, scale: 1, mobile: false, maxHeight: 2400 },
  { view: "phone", viewport: { width: 390, height: 844 }, scale: 2, mobile: true, maxHeight: 1200 },
] as const;

class CaptureStopped extends Error {
  constructor(readonly reason: CaptureFailure) {
    super(reason);
  }
}

type Fetched = { url: URL; status: number; headers: Record<string, string>; body: Buffer };

/**
 * Fetches pages and their files for the browser: http(s) only, each
 * connection to an allowed address only, redirects followed here, and the
 * bodies counted against one budget as they arrive.
 */
function guardedFetcher(options: { lookup: Lookup; allowAddress: (address: string) => boolean; deadline: number }) {
  let used = 0;
  // Checked as the connection is made, with the address it is made to.
  const lookup: LookupFunction = (host, lookupOptions, callback) => {
    options.lookup(host).then(
      (addresses) => {
        const allowed = addresses.length > 0 && addresses.every(options.allowAddress);
        if (!allowed) return callback(new CaptureStopped("not-public"), "", 4);
        const address = addresses[0];
        if (lookupOptions.all) return (callback as unknown as (e: null, all: { address: string; family: number }[]) => void)(null, [{ address, family: address.includes(":") ? 6 : 4 }]);
        callback(null, address, address.includes(":") ? 6 : 4);
      },
      (error: Error) => callback(error as NodeJS.ErrnoException, "", 4),
    );
  };

  function once(url: URL, method: string, headers: Record<string, string>, postData: Buffer | null): Promise<Omit<Fetched, "url">> {
    return new Promise((resolve, reject) => {
      if (url.protocol !== "http:" && url.protocol !== "https:") return reject(new CaptureStopped("not-public"));
      const host = url.hostname.replace(/^\[|\]$/g, "");
      // An address written as numbers is judged as it is.
      if (/^[\d.]+$|:/.test(host) && !options.allowAddress(host)) return reject(new CaptureStopped("not-public"));
      const send = url.protocol === "https:" ? httpsRequest : httpRequest;
      const left = options.deadline - Date.now();
      if (left <= 0) return reject(new CaptureStopped("timed-out"));
      const outgoing = send(url, { method, headers, lookup, timeout: left }, (incoming) => {
        const chunks: Buffer[] = [];
        incoming.on("data", (chunk: Buffer) => {
          used += chunk.length;
          if (used > CAPTURE_MAX_BYTES) {
            incoming.destroy();
            return reject(new CaptureStopped("too-big"));
          }
          chunks.push(chunk);
        });
        incoming.on("end", () => resolve({ status: incoming.statusCode ?? 0, headers: flatHeaders(incoming.headers), body: Buffer.concat(chunks) }));
        incoming.on("error", reject);
      });
      outgoing.on("timeout", () => outgoing.destroy(new CaptureStopped("timed-out")));
      outgoing.on("error", reject);
      outgoing.end(postData ?? undefined);
    });
  }

  return async function fetch(start: URL, method = "GET", headers: Record<string, string> = {}, postData: Buffer | null = null): Promise<Fetched> {
    let url = start;
    for (let hop = 0; ; hop++) {
      const answer = await once(url, method, headers, postData);
      const location = answer.headers["location"];
      if (answer.status < 300 || answer.status >= 400 || !location || hop >= MAX_REDIRECTS) return { url, ...answer };
      url = new URL(location, url);
      if (answer.status !== 307 && answer.status !== 308) {
        method = "GET";
        postData = null;
      }
    }
  };
}

function flatHeaders(headers: IncomingHttpHeaders) {
  const flat: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) if (value !== undefined) flat[name] = Array.isArray(value) ? value.join(", ") : value;
  return flat;
}

/** Headers the browser sends that Band CMS passes on (no cookies: the capture is signed in nowhere). */
function forwardedHeaders(headers: Record<string, string>) {
  const kept: Record<string, string> = {};
  for (const name of ["user-agent", "accept", "accept-language", "content-type", "referer"]) if (headers[name]) kept[name] = headers[name];
  return kept;
}

/** Captures with Chromium through playwright-core, every request fetched through the guard. */
export function browserSiteCapture(options: { lookup?: Lookup; allowAddress?: (address: string) => boolean } = {}): SiteCapture {
  const lookup = options.lookup ?? systemLookup;
  const allowAddress = options.allowAddress ?? isPublicIp;
  return {
    async capture(url) {
      const deadline = Date.now() + CAPTURE_TIMEOUT_MS;
      const fetchGuarded = guardedFetcher({ lookup, allowAddress, deadline });
      let browser: import("playwright-core").Browser | null = null;
      let timer: NodeJS.Timeout | undefined;
      const work = async (): Promise<CaptureResult> => {
        // Where the address leads, found (and checked) before a browser is opened.
        const first = await fetchGuarded(url);
        if (first.status < 200 || first.status >= 300) return { ok: false, reason: "unreachable" };
        const playwright = await import("playwright-core").catch(() => null);
        if (!playwright) return { ok: false, reason: "no-browser" };
        browser = await playwright.chromium
          .launch({
            executablePath: process.env.CAPTURE_BROWSER_PATH || undefined,
            timeout: 15_000,
            proxy: { server: DEAD_PROXY },
            args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp"],
          })
          .catch((error: unknown) => {
            log.error("design.capture_browser_missing", { errorName: error instanceof Error ? error.name : "unknown" });
            throw new CaptureStopped("no-browser");
          });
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
          let stopped: CaptureFailure | null = null;
          await context.route("**/*", async (route) => {
            const request = route.request();
            const target = new URL(request.url());
            if (target.protocol === "data:" || target.protocol === "blob:") return route.continue();
            try {
              const answer = await fetchGuarded(target, request.method(), forwardedHeaders(await request.allHeaders()), request.postDataBuffer());
              return await route.fulfill({ status: answer.status, headers: answer.headers, body: answer.body });
            } catch (error) {
              if (error instanceof CaptureStopped && error.reason === "too-big") stopped = "too-big";
              return route.abort("blockedbyclient").catch(() => undefined);
            }
          });
          // Sockets aren't needed for a picture of the page.
          await context.routeWebSocket(/.*/, (socket) => socket.close());
          const page = await context.newPage();
          // The address it led to, so the page's own links resolve as they would for a visitor.
          const response = await page.goto(first.url.href, { waitUntil: "domcontentloaded", timeout: Math.max(1, deadline - Date.now()) }).catch(() => null);
          if (stopped) return { ok: false, reason: stopped };
          if (!response || !response.ok()) return { ok: false, reason: "unreachable" };
          await page.waitForLoadState("load", { timeout: 5_000 }).catch(() => undefined);
          await page.waitForTimeout(1_000);
          if (stopped) return { ok: false, reason: stopped };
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
      };
      const timeout = new Promise<CaptureResult>((resolve) => {
        timer = setTimeout(() => resolve({ ok: false, reason: "timed-out" }), CAPTURE_TIMEOUT_MS);
      });
      try {
        return await Promise.race([work().catch((error: unknown): CaptureResult => ({ ok: false, reason: error instanceof CaptureStopped ? error.reason : "unreachable" })), timeout]);
      } finally {
        clearTimeout(timer);
        await (browser as import("playwright-core").Browser | null)?.close().catch(() => undefined);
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

/** The capture this copy of Band CMS uses: the stand-in where the stand-in model is set (no network in tests or CI), Chromium otherwise. */
export function configuredSiteCapture(): SiteCapture {
  return process.env.AI_DESIGN_MODEL === "stand-in" ? standInSiteCapture : browserSiteCapture();
}
