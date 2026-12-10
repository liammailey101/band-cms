import { describe, expect, it } from "vitest";
import { get, platformDomain } from "./http";

/**
 * Runs against the real app (`next start`) on a seeded database.
 * See the "End-to-end" step in .github/workflows/ci.yml.
 */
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

  it("keeps a Site's /admin path on the Site, away from the admin screens", async () => {
    const res = await get(`undertones.${platformDomain}`, "/admin/midnight-mango");

    expect(res.status).toBe(404);
    expect(res.body).not.toContain("Sign in");
  });
});
