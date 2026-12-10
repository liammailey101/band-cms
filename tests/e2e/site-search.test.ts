import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** A Designer adds the Site search to a Page; visitors search from the live Site. */
const run = Date.now().toString(36);
const siteHost = `undertones.${platformDomain}`;
let cookie = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("site search", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("searches from a published Page, by the address's q, and pages nothing past the last", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const builder = (await post(`${sitePath}/pages`, { title: `Search ${run}`, slug: `search-${run}` })).headers.location as string;
    const id = /#c-([0-9a-f-]{36})$/.exec((await post(`${builder}/components`, { type: "site-search" })).headers.location as string)![1];
    await post(`${builder}/components/${id}`, { heading: "Search", pageSize: "10", aboutPage: "/about" });
    // The about Page must be an address on the Site.
    expect((await post(`${builder}/components/${id}`, { heading: "", pageSize: "10", aboutPage: "javascript:alert(1)" })).headers.location).toContain(
      "error=settings-invalid&field=aboutPage",
    );
    await post(`${builder}/publish`);

    const empty = await get(siteHost, `/search-${run}`);
    expect(empty.status).toBe(200);
    expect(empty.body).toContain('role="search"');
    const none = await get(siteHost, `/search-${run}?q=${encodeURIComponent(`zz${run}zz`)}`);
    expect(none.body).toContain(`No results for “zz${run}zz”.`);
    expect((await get(siteHost, `/search-${run}/page/2?q=zz`)).status).toBe(404);
    // The Artist's own name matches, linking to the about Page.
    const artist = await get(siteHost, `/search-${run}?q=undertones`);
    expect(artist.body).toContain('<p class="c-site-search__artist"><a href="/about">About The Undertones</a></p>');
  });
});
