import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { browserSiteCapture, CAPTURE_MAX_BYTES } from "./site-capture";

/**
 * A real Chromium against a local server. The server's name is made to look
 * public through the lookup (the browser still reaches it on this machine),
 * while anything addressed by a private IP is refused as in production.
 */
describe("capturing a reference site", () => {
  let server: Server;
  let port = 0;
  const requested: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      requested.push(request.url ?? "");
      if (request.url === "/") {
        response.setHeader("content-type", "text/html");
        response.end(`<!doctype html><title>Band</title><body style="margin:0;background:#c33"><h1 style="height:3000px">The Band</h1><img src="http://127.0.0.1:${port}/secret.png" alt=""></body>`);
      } else if (request.url === "/hop") {
        response.writeHead(302, { location: `http://127.0.0.1:${port}/` }).end();
      } else if (request.url === "/huge") {
        response.setHeader("content-type", "text/html");
        response.end(`<!doctype html><title>Huge</title><p>${"x".repeat(CAPTURE_MAX_BYTES + 10)}</p>`);
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const capture = browserSiteCapture({ lookup: async () => ["93.184.215.14"] });

  it("takes desktop and phone screenshots, keeping the top of a long page, and never fetches private addresses", async () => {
    const result = await capture.capture(new URL(`http://localhost:${port}/`));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shots.map((s) => [s.view, s.mediaType])).toEqual([
      ["desktop", "image/jpeg"],
      ["phone", "image/jpeg"],
    ]);
    const [desktop, phone] = await Promise.all(result.shots.map((s) => sharp(s.bytes).metadata()));
    expect([desktop.width, desktop.height]).toEqual([1280, 2400]);
    expect([phone.width, phone.height]).toEqual([780, 2400]);
    expect(requested).not.toContain("/secret.png");
  }, 60_000);

  it("refuses an address that leads to a private network, before opening a browser", async () => {
    const result = await browserSiteCapture({ lookup: async () => ["10.0.0.8"] }).capture(new URL(`http://localhost:${port}/`));
    expect(result).toEqual({ ok: false, reason: "not-public" });
  });

  it("does not follow a redirect to a private address", async () => {
    requested.length = 0;
    const result = await capture.capture(new URL(`http://localhost:${port}/hop`));
    expect(result).toEqual({ ok: false, reason: "unreachable" });
    expect(requested).toEqual(["/hop"]);
  }, 60_000);

  it("stops a page that loads too much", async () => {
    const result = await capture.capture(new URL(`http://localhost:${port}/huge`));
    expect(result).toEqual({ ok: false, reason: "too-big" });
  }, 60_000);

  it("tells a site that isn't there", async () => {
    const result = await capture.capture(new URL(`http://localhost:${port}/missing`));
    expect(result).toEqual({ ok: false, reason: "unreachable" });
  }, 60_000);
});
