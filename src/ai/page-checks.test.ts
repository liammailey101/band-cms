import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { browserPageChecker, failuresProblem, plainFailure, type A11yFailure } from "./page-checks";

/**
 * A real Chromium running axe against a local server: one Page whose grey
 * text fails contrast only at phone width, one that passes, and one that
 * isn't there.
 */
describe("checking Pages for accessibility", () => {
  let server: Server;
  let origin = "";
  const requested: string[] = [];

  beforeAll(async () => {
    server = createServer((request, response) => {
      requested.push(request.url ?? "");
      const page = (body: string) => {
        response.setHeader("content-type", "text/html");
        response.end(`<!doctype html><html lang="en"><title>Band</title><body><main><h1>The Band</h1>${body}</main></body></html>`);
      };
      if (request.url === "/faint") {
        page(
          `<style>@media (max-width: 40em) { .c-gig-list__venue { color: #aaa; background: #fff; } }</style><p class="c-gig-list__venue">The Venue, Derry</p><p class="c-gig-list__venue">The Ulster Hall, Belfast</p><img src="https://elsewhere.example/x.png" alt="">`,
        );
      } else if (request.url === "/fine") {
        page(`<p style="color:#222;background:#fff">Plain dark text.</p>`);
      } else {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("runs the WCAG 2.2 AA checks at desktop and phone width, and fetches nothing from other sites", async () => {
    requested.length = 0;
    const result = await browserPageChecker().check([
      { path: "/gigs", url: `${origin}/faint` },
      { path: "/about", url: `${origin}/fine` },
    ]);
    expect(result).toEqual({
      ok: true,
      failures: [
        {
          path: "/gigs",
          view: "phone",
          rule: "color-contrast",
          impact: "serious",
          help: expect.stringContaining("contrast"),
          count: 2,
          example: ".c-gig-list__venue",
          detail: expect.stringMatching(/contrast of 2\.\d+ \(foreground color: #aaaaaa, background color: #ffffff/),
        },
      ],
    });
    expect(requested.sort()).toEqual(["/faint", "/faint", "/fine", "/fine"]);
  }, 60_000);

  it("says a Page it couldn't load couldn't be checked", async () => {
    expect(await browserPageChecker().check([{ path: "/gone", url: `${origin}/gone` }])).toEqual({ ok: false, reason: "unreachable" });
  }, 30_000);
});

const contrast: A11yFailure = {
  path: "/gigs",
  view: "phone",
  rule: "color-contrast",
  impact: "serious",
  help: "Elements must meet minimum color contrast ratio thresholds",
  count: 2,
  example: ".c-gig-list__venue",
  detail: "Element has insufficient color contrast of 2.32 (foreground color: #aaaaaa, background color: #ffffff, font size: 12.0pt (16px), font weight: normal). Expected contrast ratio of 4.5:1",
};

describe("saying what failed", () => {
  it("puts a failure in plain words for the Designer", () => {
    expect(plainFailure(contrast)).toBe("Gigs page (/gigs), at phone width: text doesn't stand out enough from its background, in 2 places, such as .c-gig-list__venue.");
    expect(plainFailure({ ...contrast, path: "/", view: "desktop", rule: "some-new-rule", help: "Things must be right", count: 1 })).toBe(
      "Home page (/), at desktop width: things must be right, in 1 place, such as .c-gig-list__venue.",
    );
  });

  it("gives the creator every failure with axe's own detail, to fix in its next answer", () => {
    const problem = failuresProblem([contrast]);
    expect(problem).toContain("WCAG 2.2 AA");
    expect(problem).toContain("/gigs at phone width (390px): color-contrast");
    expect(problem).toContain(".c-gig-list__venue");
    expect(problem).toContain("Expected contrast ratio of 4.5:1");
  });
});
