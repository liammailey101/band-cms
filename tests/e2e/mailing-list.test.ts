import { beforeAll, describe, expect, it } from "vitest";
import { platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Mailing list sign-up against the real app. The services themselves are
 * stood in for in the unit tests (src/mailing/mailing-lists.test.ts); here no
 * list is connected, so nothing leaves the machine.
 */
const siteHost = `undertones.${platformDomain}`;
const origin = `http://${siteHost}`;

function signUp(form: Record<string, string>, extra: { origin?: string } = {}) {
  return send(siteHost, "/_mailing-list", { form: { returnPath: "/news?mailing=sent", ...form }, origin: extra.origin ?? origin });
}

describe("mailing list sign-up", () => {
  let cookie = "";
  let screen = "";

  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/fans"/.exec(home.body)?.[1] ?? /\/midnight-mango\/artists\/([0-9a-f-]{36})/.exec(home.body)![1];
    screen = `/midnight-mango/artists/${artistId}/mailing-list`;
  });

  it("lets Staff connect a Mailchimp or Kit account, refusing a key that can't be right without calling the service", async () => {
    const page = await send(adminHost, screen, { cookie });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Connect an account");
    const refused = await send(adminHost, `${screen}/connect`, { form: { provider: "mailchimp", apiKey: "not-a-key" }, cookie });
    expect(refused.headers.location).toBe(`${screen}?error=mailing-key-invalid&field=apiKey`);
    expect((await send(adminHost, `${screen}/connect`, { form: { provider: "kit", apiKey: "x".repeat(20) }, cookie, origin: "https://evil.example" })).status).toBe(403);
  });

  it("takes a visitor back to the page they came from with a kind outcome", async () => {
    // No list connected for this Artist: the service is unavailable, never an error page.
    expect((await signUp({ email: "fan@example.com" })).headers.location).toBe("/news?mailing=unavailable");
    expect((await signUp({ email: "not an address" })).headers.location).toBe("/news?mailing=invalid");
    // A bot filling the hidden box is told it worked, and nothing is sent.
    expect((await signUp({ email: "bot@example.com", bc_leave_empty: "spam" })).headers.location).toBe("/news?mailing=sent");
    expect((await signUp({ email: "fan@example.com" }, { origin: "https://evil.example" })).status).toBe(403);
  });
});
