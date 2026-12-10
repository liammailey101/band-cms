import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** A Designer-capable owner builds a Page from Components, previews the Draft and publishes it. */
const run = Date.now().toString(36);
const siteHost = `undertones.${platformDomain}`;
let cookie = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("building a Page", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("creates a Page, adds and configures a Component, previews the Draft, then publishes it", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)?.[1];
    expect(sitePath).toBeDefined();

    const created = await post(`${sitePath}/pages`, { title: `Tour ${run}`, slug: `tour-${run}` });
    const builder = created.headers.location as string;
    expect(builder).toMatch(/^\/midnight-mango\/pages\/[0-9a-f-]{36}$/);

    expect((await post(`${builder}/components`, { type: "rich-text" })).headers.location).toBe(builder);
    const builderPage = await send(adminHost, builder, { cookie });
    const componentId = /id="c-([0-9a-f-]{36})"/.exec(builderPage.body)?.[1];
    const saved = await post(`${builder}/components/${componentId}`, { blocks: `# On tour ${run}\n\nSee you there.` });
    expect(saved.status).toBe(303);

    // Not live yet.
    expect((await get(siteHost, `/tour-${run}`)).status).toBe(404);

    // The private preview shows the Draft on the Site, kept out of search engines.
    const preview = await post(`${builder}/preview`);
    const previewUrl = new URL(preview.headers.location as string);
    expect(previewUrl.host.split(":")[0]).toBe(siteHost);
    const shown = await get(siteHost, previewUrl.pathname);
    expect(shown.status).toBe(200);
    expect(shown.body).toContain(`On tour ${run}`);
    expect(shown.body).toMatch(/<meta name="robots" content="noindex, nofollow"/);
    expect((await get(siteHost, "/_preview/made-up-token")).status).toBe(404);

    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
    const live = await get(siteHost, `/tour-${run}`);
    expect(live.status).toBe(200);
    expect(live.body).toContain(`<h1>On tour ${run}</h1>`);
  });

  it("explains invalid input on the builder rather than saving it", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];

    const refused = await post(`${sitePath}/pages`, { title: "Bad", slug: "Not valid!" });

    expect(refused.headers.location).toBe(`${sitePath}?error=path-invalid&field=slug`);
  });
});
