import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** An owner adds a second Site and makes it the Artist's Main Site, where its Social posts link. */
let cookie = "";
let firstSite = "";
let secondSite = "";

describe("Main Site", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    const subdomain = `zz-main-${Date.now().toString(36)}`;
    await send(adminHost, `/midnight-mango/artists/${artistId}/sites`, { method: "POST", form: { name: "Zz Tour", subdomain, template: "blank" }, cookie });
    const artist = await send(adminHost, `/midnight-mango/artists/${artistId}`, { cookie });
    firstSite = /Main Site<\/span>[\s\S]*?href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(artist.body)![1];
    secondSite = new RegExp(`href="(/midnight-mango/sites/[0-9a-f-]{36})"[^>]*>Pages<span class="sr-only"> of Zz Tour<`).exec(artist.body)![1];
  });

  afterAll(async () => {
    await send(adminHost, `${firstSite}/main`, { method: "POST", form: {}, cookie });
  });

  it("is marked on the Artist's Sites, and another Site can take over", async () => {
    expect((await send(adminHost, `${firstSite}/settings`, { cookie })).body).toContain("Main Site. Social posts link to items here");
    const other = await send(adminHost, `${secondSite}/settings`, { cookie });
    expect(other.body).toContain("Make this the Main Site");

    const set = await send(adminHost, `${secondSite}/main`, { method: "POST", form: {}, cookie });
    expect(set.headers.location).toBe(`${secondSite}/settings?main=1`);
    expect((await send(adminHost, set.headers.location as string, { cookie })).body).toMatch(/Zz Tour is now .+&#x27;s Main Site\./);
    expect((await send(adminHost, `${firstSite}/settings`, { cookie })).body).toContain("Main Site is Zz Tour.");
  });
});
