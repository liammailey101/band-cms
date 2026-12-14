import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { browserSiteCapture, CAPTURE_MAX_BYTES } from "./site-capture";

/**
 * A real Chromium against a local server, every request fetched through the
 * guard. Names are looked up by the test: band.test and other.test lead to
 * 127.0.0.1, the one address allowed here; secret.test leads to 127.0.0.2,
 * standing for a private network the server answers on too, so anything
 * that reached it would be recorded.
 */
describe("capturing a reference site", () => {
  let server: Server;
  let port = 0;
  const requested: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      requested.push(`${request.headers.host?.split(":")[0]}${request.url}`);
      const at = (host: string, path: string) => `http://${host}:${port}${path}`;
      if (request.url === "/") {
        response.setHeader("content-type", "text/html");
        response.end(
          `<!doctype html><title>Band</title><body style="margin:0;background:#c33"><h1 style="height:3000px">The Band</h1><img src="${at("secret.test", "/secret.png")}" alt=""><img src="http://127.0.0.2:${port}/literal.png" alt=""></body>`,
        );
      } else if (request.url === "/hop") {
        response.writeHead(302, { location: at("other.test", "/hop2") }).end();
      } else if (request.url === "/hop2") {
        response.writeHead(302, { location: at("secret.test", "/") }).end();
      } else if (request.url === "/moved") {
        response.writeHead(301, { location: at("other.test", "/") }).end();
      } else if (request.url === "/huge") {
        response.setHeader("content-type", "text/html");
        response.end(`<!doctype html><title>Huge</title><p>${"x".repeat(CAPTURE_MAX_BYTES + 10)}</p>`);
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  const names: Record<string, string> = { "band.test": "127.0.0.1", "other.test": "127.0.0.1", "secret.test": "127.0.0.2" };
  const capture = browserSiteCapture({ lookup: async (host) => (names[host] ? [names[host]] : []), allowAddress: (address) => address === "127.0.0.1" });
  const site = (host: string, path: string) => new URL(`http://${host}:${port}${path}`);

  it("takes desktop and phone screenshots, keeping the top of a long page, and never fetches private addresses", async () => {
    requested.length = 0;
    const result = await capture.capture(site("band.test", "/"));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.shots.map((s) => [s.view, s.mediaType])).toEqual([
      ["desktop", "image/jpeg"],
      ["phone", "image/jpeg"],
    ]);
    const [desktop, phone] = await Promise.all(result.shots.map((s) => sharp(s.bytes).metadata()));
    expect([desktop.width, desktop.height]).toEqual([1280, 2400]);
    expect([phone.width, phone.height]).toEqual([780, 2400]);
    expect(requested.filter((r) => !r.startsWith("band.test/"))).toEqual([]);
  }, 60_000);

  it("refuses an address that leads to a private network, before opening a browser", async () => {
    requested.length = 0;
    expect(await capture.capture(site("secret.test", "/"))).toEqual({ ok: false, reason: "not-public" });
    expect(await capture.capture(site("nowhere.test", "/"))).toEqual({ ok: false, reason: "not-public" });
    expect(requested).toEqual([]);
  });

  it("follows redirects only to allowed addresses, checking every hop", async () => {
    requested.length = 0;
    expect(await capture.capture(site("band.test", "/hop"))).toEqual({ ok: false, reason: "not-public" });
    expect(requested).toEqual(["band.test/hop", "other.test/hop2"]);
    expect((await capture.capture(site("band.test", "/moved"))).ok).toBe(true);
  }, 60_000);

  it("stops a page that loads too much", async () => {
    expect(await capture.capture(site("band.test", "/huge"))).toEqual({ ok: false, reason: "too-big" });
  }, 60_000);

  it("tells a site that isn't there", async () => {
    expect(await capture.capture(site("band.test", "/missing"))).toEqual({ ok: false, reason: "unreachable" });
  }, 60_000);
});
