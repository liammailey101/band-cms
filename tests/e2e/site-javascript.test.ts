import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { get, platformDomain } from "./http";

const site = `undertones.${platformDomain}`;

/** The scripts a modern browser runs for a Site page: `noModule` polyfills are only for old browsers. */
async function scriptsOf(path: string) {
  const page = await get(site, path);
  const sources = [...page.body.matchAll(/<script\b[^>]*>/g)]
    .map((tag) => tag[0])
    .filter((tag) => !/\bnoModule\b/i.test(tag))
    .flatMap((tag) => /\bsrc="([^"]+)"/.exec(tag)?.[1] ?? []);
  return Promise.all(sources.map(async (src) => (await get(site, src.replaceAll("&amp;", "&"))).bytes));
}

describe("a Site page's JavaScript (#156)", () => {
  it("has none of the admin's code: no editor, no admin components", async () => {
    const code = (await scriptsOf("/")).map((bytes) => bytes.toString("utf8")).join("\n");

    expect(code).not.toContain("ProseMirror");
    expect(code).not.toContain("data-slot");
    expect(code).not.toMatch(/radix/i);
  });

  it("stays within the framework's size, plus a few KB for the Site's own interactive parts", async () => {
    const gzipped = (await scriptsOf("/")).reduce((total, bytes) => total + gzipSync(bytes).length, 0);

    // About 135 KB of React and Next.js and 4 KB of Site Components, gzipped, in December 2026.
    expect(gzipped).toBeLessThan(150 * 1024);
  });
});
