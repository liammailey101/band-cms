import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** A Designer lists a previous site's addresses; the Site sends visitors on from them. */
const siteHost = `undertones.${platformDomain}`;
const old = `/old-${Date.now().toString(36)}`;
let cookie = "";
let redirectsPath = "";

describe("Site redirects", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    redirectsPath = `${/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/theme"/.exec(home.body)![1]}/redirects`;
  });

  afterAll(async () => {
    await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: "" }, cookie });
  });

  it("saves the old addresses, which then go on permanently", async () => {
    const screen = await send(adminHost, redirectsPath, { cookie });
    expect(screen.status).toBe(200);
    expect(screen.body).toContain('name="redirects"');

    const saved = await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: `${old} | /\n${old}/{slug} | /news/{slug}` }, cookie });
    expect(saved.headers.location).toBe(`${redirectsPath}?saved=1`);
    const moved = await get(siteHost, `${old}/teenage-kicks`);
    expect(moved.status).toBe(308);
    expect(moved.headers.location).toBe("/news/teenage-kicks");
    expect((await send(adminHost, redirectsPath, { cookie })).body).toContain(`${old} | /`);
  });

  it("refuses redirects that can't work, naming the line, and keeps the saved ones", async () => {
    const refused = await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: `${old} | /\nnope | /` }, cookie });
    expect(refused.headers.location).toMatch(/\?error=redirect-invalid&field=redirects&detail=2$/);
    const screen = await send(adminHost, refused.headers.location as string, { cookie });
    expect(screen.body).toContain("near line 2");
    expect((await get(siteHost, `${old}/x`)).status).toBe(308);
  });
});
