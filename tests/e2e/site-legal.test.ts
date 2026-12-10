import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The cookie banner and choice, and the generated privacy, cookie and accessibility pages, against the real app. */
const siteHost = `undertones.${platformDomain}`;
const origin = `http://${siteHost}`;
const run = Date.now().toString(36);

function choose(choice: string, returnPath = "/", extra: { origin?: string } = {}) {
  return send(siteHost, "/_consent", { form: { choice, returnPath }, origin: extra.origin ?? origin });
}

describe("cookie choices on Sites", () => {
  it("shows the banner on a first visit, remembers the choice, and lets the visitor change it on the cookie page", async () => {
    const first = await get(siteHost, "/");
    expect(first.body).toContain('<section class="bc-consent" aria-labelledby="bc-consent-title">');
    expect(first.body).toContain('value="essential"');

    const chosen = await choose("essential", "/?from=banner");
    expect(chosen.status).toBe(303);
    expect(chosen.headers.location).toBe("/?from=banner");
    const setCookie = String(chosen.headers["set-cookie"]);
    expect(setCookie).toMatch(/^bc_consent=essential;/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Expires=/i);
    const cookie = "bc_consent=essential";

    const again = await send(siteHost, "/", { cookie });
    expect(again.body).not.toContain('class="bc-consent"');
    expect(again.body).toContain('<p class="bc-cookie-settings"><a href="/cookies">Cookie settings</a></p>');
    const cookiesPage = await send(siteHost, "/cookies", { cookie });
    expect(cookiesPage.status).toBe(200);
    expect(cookiesPage.body).toContain("You have chosen essential cookies only.");
    expect((await send(siteHost, "/cookies", { cookie: "bc_consent=all" })).body).toContain("You have allowed all cookies.");
  });

  it("refuses a choice from another site, an unknown choice, and a return address off the Site", async () => {
    expect((await choose("all", "/", { origin: "https://evil.example" })).status).toBe(403);
    expect((await choose("some")).status).toBe(400);
    expect((await choose("all", "//evil.example/")).headers.location).toBe("/");
  });
});

describe("privacy, cookie and accessibility pages", () => {
  let cookie = "";
  let legalPath = "";

  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    legalPath = `${sitePath}/legal`;
  });

  it("are on every Site, and follow the details Staff save", async () => {
    for (const [path, title] of [["/privacy", "Privacy notice"], ["/cookies", "Cookies"], ["/accessibility", "Accessibility statement"]]) {
      const page = await get(siteHost, path);
      expect(page.status, path).toBe(200);
      expect(page.body).toContain(`<h1>${title}</h1>`);
      expect(page.body).toContain(`<title>${title}</title>`);
    }

    const screen = await send(adminHost, legalPath, { cookie });
    expect(screen.status).toBe(200);
    expect(screen.body).toContain("Services found on this Site");

    const saved = await send(adminHost, `${legalPath}/save`, { form: { ownerName: `Mango ${run}`, contactEmail: "privacy@mango.test", postalAddress: "", otherServices: "" }, cookie });
    expect(saved.headers.location).toBe(`${legalPath}?saved=1`);
    const privacy = await get(siteHost, "/privacy");
    expect(privacy.body).toContain(`Mango ${run} runs`);
    expect(privacy.body).toContain("privacy@mango.test");

    const refused = await send(adminHost, `${legalPath}/save`, { form: { ownerName: "", contactEmail: "nope", postalAddress: "", otherServices: "" }, cookie });
    expect(refused.headers.location).toBe(`${legalPath}?error=email-invalid&field=contactEmail`);
  });
});
