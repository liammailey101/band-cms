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

    expect((await post(`${builder}/components`, { type: "rich-text" })).headers.location).toMatch(new RegExp(`^${builder}#c-[0-9a-f-]{36}$`));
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

  it("shows the Site's own Page not found, inside its Site frame, at any address with nothing there", async () => {
    const missing = `/nothing-here-${run}`;
    expect((await get(siteHost, missing)).status).toBe(404);

    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const builder = (await post(`${sitePath}/pages`, { title: "Page not found", slug: "not-found" })).headers.location as string;
    await post(`${builder}/components`, { type: "rich-text" });
    const componentId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, builder, { cookie })).body)![1];
    await post(`${builder}/components/${componentId}`, { blocks: `# Page not found ${run}\n\nSorry — that page doesn't exist, or it has moved.`, width: "text" });
    await post(`${builder}/publish`);
    const after = await get(siteHost, missing);
    expect(after.status).toBe(404);
    // Next.js sends a 404's page for the browser to draw (#113), so look in what it sends rather than the first HTML.
    expect(after.body).toContain(`Page not found ${run}`);
    // With the Site's own stylesheet.
    expect(after.body).toMatch(/_site\.css\?h=[0-9a-f]+/);
  });

  it("keeps a live Page out of search engines when its settings ask", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const builder = (await post(`${sitePath}/pages`, { title: `Press ${run}`, slug: `press-${run}` })).headers.location as string;
    await post(`${builder}/publish`);
    expect((await get(siteHost, `/press-${run}`)).body).not.toContain('name="robots"');

    const settings = await send(adminHost, `${builder}?tab=page`, { cookie });
    expect(settings.body).toContain("Keep out of search engines");
    await post(`${builder}/settings`, { title: `Press ${run}`, slug: `press-${run}`, seoTitle: "", seoDescription: "", hideFromSearch: "on" });
    await post(`${builder}/publish`);
    expect((await get(siteHost, `/press-${run}`)).body).toMatch(/<meta name="robots" content="noindex, follow"/);
  });

  it("nests Components in a section's columns and shows them on the live Page", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const builder = (await post(`${sitePath}/pages`, { title: `Layout ${run}`, slug: `layout-${run}` })).headers.location as string;
    const add = async (type: string, into?: { parent: string; slot: number }) => {
      const added = await post(`${builder}/components`, { type, ...(into ? { parent: into.parent, slot: String(into.slot) } : {}) });
      return /#c-([0-9a-f-]{36})$/.exec(added.headers.location as string)![1];
    };
    const section = await add("section");
    const columns = await add("columns", { parent: section, slot: 0 });
    const button = await add("button", { parent: columns, slot: 1 });
    await post(`${builder}/components/${button}`, { label: "Shop", link: "https://shop.example.com", style: "primary", align: "start" });

    // Columns can't hold a section; the builder says why.
    const refused = await post(`${builder}/components`, { type: "section", parent: columns, slot: "0" });
    expect(refused.headers.location).toContain("error=layout-not-allowed-here");
    // Site chrome belongs on the Site frame.
    expect((await post(`${builder}/components`, { type: "header" })).headers.location).toContain("error=component-frame-only");

    const screen = await send(adminHost, builder, { cookie });
    expect(screen.body).toContain("Add a Component to column 2 of 1.1. Columns");

    await post(`${builder}/publish`);
    const live = await get(siteHost, `/layout-${run}`);
    expect(live.body).toMatch(
      /<div class="c-columns c-columns--2 c-columns--equal"><div class="c-columns__column"><\/div><div class="c-columns__column"><p class="c-button c-button--start"><a href="https:\/\/shop.example.com\/"/,
    );
  });

  it("opens the Site frame from the Site's Pages, the same one each time", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const first = await post(`${sitePath}/frame`);
    expect(first.headers.location).toMatch(/^\/midnight-mango\/pages\/[0-9a-f-]{36}$/);
    expect((await post(`${sitePath}/frame`)).headers.location).toBe(first.headers.location);
    const screen = await send(adminHost, first.headers.location as string, { cookie });
    expect(screen.body).toContain("The Site frame shows around every Page");
    expect(screen.body).toContain("Page content");
  });

  it("explains invalid input on the builder rather than saving it", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];

    const refused = await post(`${sitePath}/pages`, { title: "Bad", slug: "Not valid!" });

    expect(refused.headers.location).toBe(`${sitePath}/new?error=path-invalid&field=slug`);
  });
});
