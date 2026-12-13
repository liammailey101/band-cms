import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Design with AI against the real app, with the recorded stand-in model
 * (AI_DESIGN_MODEL=stand-in; CI sets it, so no key is needed). What the
 * creator stores and checks is shown in src/ai/design-sessions.test.tsx.
 */
let cookie = "";
let designPath = "";

describe("Design with AI", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    designPath = `${/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/theme"/.exec(home.body)![1]}/design`;
  });

  it("makes a design from a brief and previews it on the Site's own address with sample content", async () => {
    expect((await send(adminHost, `${designPath}/start`, { form: { brief: "" }, cookie })).headers.location).toBe(`${designPath}?error=brief-missing&field=brief#brief`);

    const made = await send(adminHost, `${designPath}/start`, { form: { brief: "A loud punk band, black and white with one bright colour." }, cookie });
    const next = String(made.headers.location);
    const sessionId = /\?session=([0-9a-f-]{36})#/.exec(next)![1];
    const screen = await send(adminHost, next, { cookie });
    expect(screen.status).toBe(200);
    expect(screen.body).toContain("Design on Photo hero");
    expect(screen.body).toContain("photocopied punk");

    const opened = await send(adminHost, `${designPath}/${sessionId}/preview`, { method: "POST", cookie });
    const preview = new URL(String(opened.headers.location));
    expect(preview.pathname).toMatch(/^\/_design\/[\w-]+$/);
    const page = await send(preview.hostname, preview.pathname);
    expect(page.status).toBe(200);
    expect(page.body).toContain("Stand-in design: photocopied punk.");
    expect(page.body).toContain("noindex");
    // Nothing went live: the Site's own home Page doesn't have the design's CSS.
    expect((await send(preview.hostname, "/")).body).not.toContain("Stand-in design");
  });
});
