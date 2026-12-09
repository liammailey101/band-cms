import { request } from "node:http";
import { describe, expect, it } from "vitest";

/**
 * Runs against the real app (`next start`) on a seeded database.
 * See the "End-to-end" step in .github/workflows/ci.yml.
 */
const baseUrl = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000");
const platformDomain = process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";

function get(host: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(
      { hostname: baseUrl.hostname, port: baseUrl.port, path, headers: { host } },
      (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

describe("the app serves Sites by host name", () => {
  it("renders the seeded Site's home Page at its free platform address", async () => {
    const res = await get(`undertones.${platformDomain}`, "/");

    expect(res.status).toBe(200);
    expect(res.body).toContain("<h1>The Undertones</h1>");
    expect(res.body).toContain("<title>The Undertones</title>");
  });

  it("returns a not-found page for an unknown host", async () => {
    const res = await get(`nobody.${platformDomain}`, "/");

    expect(res.status).toBe(404);
    expect(res.body).toContain("Page not found");
  });

  it("returns a not-found page for a path the Site has no Page at", async () => {
    const res = await get(`undertones.${platformDomain}`, "/no-such-page");

    expect(res.status).toBe(404);
  });
});
