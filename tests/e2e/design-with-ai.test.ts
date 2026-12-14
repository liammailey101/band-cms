import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Design with AI against the real app, with the recorded stand-in model
 * (AI_DESIGN_MODEL=stand-in; CI sets it, so no key is needed). It works on a
 * new blank Site of its own, so building leaves the seeded Sites alone. What
 * the creator stores and checks is shown in src/ai/design-sessions.test.tsx.
 */
let cookie = "";
let sitePath = "";
let designPath = "";

const sessionOf = (location: string) => /\?session=([0-9a-f-]{36})/.exec(location)![1];
const previewLinks = (body: string) => [...body.matchAll(/<a[^>]*href="(https?:\/\/[^"]+\/_design\/[\w.~-]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

describe("Design with AI", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    const subdomain = `zz-design-${Date.now().toString(36)}`;
    await send(adminHost, `/midnight-mango/artists/${artistId}/sites`, { method: "POST", form: { name: `Zz Design ${subdomain}`, subdomain, template: "blank" }, cookie });
    const artist = await send(adminHost, `/midnight-mango/artists/${artistId}`, { cookie });
    sitePath = new RegExp(`Zz Design ${subdomain}[\\s\\S]*?href="(/midnight-mango/sites/[0-9a-f-]{36})"`).exec(artist.body)![1];
    designPath = `${sitePath}/design`;
  });

  it("offers three directions, previews each with sample content, mixes two and builds the Site's Pages as Drafts", async () => {
    expect((await send(adminHost, `${designPath}/start`, { form: { brief: "" }, cookie })).headers.location).toBe(`${designPath}?error=brief-missing&field=brief#brief`);

    const made = await send(adminHost, `${designPath}/start`, { form: { brief: "A loud punk band, black and white with one bright colour." }, cookie });
    const sessionId = sessionOf(String(made.headers.location));
    const screen = await send(adminHost, String(made.headers.location), { cookie });
    expect(screen.status).toBe(200);
    for (const n of [1, 2, 3]) expect(screen.body).toContain(`Direction ${n}:`);
    const links = previewLinks(screen.body);
    expect(links).toHaveLength(3);

    const preview = new URL(links[0]);
    const page = await send(preview.hostname, preview.pathname);
    expect(page.status).toBe(200);
    expect(page.body).toContain("Stand-in design: photocopied punk.");
    expect(page.body).toContain("noindex");
    expect((await send(preview.hostname, `${preview.pathname}x`)).status).toBe(404);

    const mixed = await send(adminHost, `${designPath}/${sessionId}/mix`, { form: { instruction: "Direction 1 with the type of direction 2." }, cookie });
    expect(mixed.headers.location).toBe(`${designPath}?session=${sessionId}&mixed=4#design-${sessionId}`);
    const afterMix = await send(adminHost, String(mixed.headers.location), { cookie });
    expect(afterMix.body).toContain("Direction 4:");
    expect(afterMix.body).toContain("Asked for: Direction 1 with the type of direction 2.");

    const directionId = new RegExp(`${designPath}/${sessionId}/([0-9a-f-]{36})/build`).exec(screen.body)![1];
    const built = await send(adminHost, `${designPath}/${sessionId}/${directionId}/build`, { method: "POST", form: {}, cookie });
    expect(built.headers.location).toMatch(new RegExp(`^${designPath}\\?session=${sessionId}&built=\\d+#`));
    expect((await send(adminHost, String(built.headers.location), { cookie })).body).toContain("Built");

    // Built as Drafts and an unpublished Theme version: nothing went live.
    expect((await send(preview.hostname, "/")).body).not.toContain("Stand-in design");
  });
});
