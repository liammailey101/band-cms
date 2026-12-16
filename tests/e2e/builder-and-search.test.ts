import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The two-pane Page builder, the top-bar search and item breadcrumbs (issue #60), against the real app. */
const run = Date.now().toString(36);
let cookie = "";
let builder = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("the Page builder's two panes, search and breadcrumbs", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    builder = (await post(`${sitePath}/pages`, { title: `Panes ${run}`, slug: `panes-${run}` })).headers.location as string;
  });

  it("lists Components as cards, opens the chosen one in the settings panel, and says when it is saved", async () => {
    const ids: string[] = [];
    for (const type of ["rich-text", "divider", "spacer"]) {
      ids.push(/#c-([0-9a-f-]{36})$/.exec((await post(`${builder}/components`, { type })).headers.location as string)![1]);
    }
    const list = await send(adminHost, builder, { cookie });
    expect(list.body).toContain("Choose a Component in the list to change its settings.");
    expect(list.body).toContain(`More actions: 1. Rich text`);

    const saved = await post(`${builder}/components/${ids[0]}`, { blocks: `Hello ${run}` });
    expect(saved.headers.location).toBe(`${builder}?component=${ids[0]}&saved=1#settings-title`);
    const chosen = await send(adminHost, saved.headers.location as string, { cookie });
    expect(chosen.body).toContain("Saved to Draft just now.");
    expect(chosen.body).toContain(`Hello ${run}`);
    expect(chosen.body).toContain("Save Rich text");
    expect(chosen.body).toMatch(/aria-current="true"[^>]*>1\. Rich text/);

    // Dragging posts the new place, counted from 0.
    await post(`${builder}/components/${ids[2]}/move`, { position: "0" });
    const moved = await send(adminHost, builder, { cookie });
    expect(moved.body.indexOf(`id="c-${ids[2]}"`)).toBeLessThan(moved.body.indexOf(`id="c-${ids[0]}"`));
    expect((await send(adminHost, `${builder}?tab=page&component=${ids[0]}`, { cookie })).body).toContain("Save settings");
  });

  it("ends the breadcrumb with the Page's name", async () => {
    const page = await send(adminHost, builder, { cookie });
    expect(page.body).toMatch(new RegExp(`aria-current="page"[^>]*>Page: Panes ${run}<`));
  });

  it("finds Pages from the top-bar search", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    expect(home.body).toContain('action="/midnight-mango/search"');
    const found = await send(adminHost, `/midnight-mango/search?q=${encodeURIComponent(`panes ${run}`)}`, { cookie });
    expect(found.status).toBe(200);
    expect(found.body).toContain(`href="${builder}"`);
    expect((await send(adminHost, "/midnight-mango/search?q=x", { cookie })).body).toContain("Type at least 2 letters.");
    expect((await send(adminHost, "/midnight-mango/search?q=tour")).status).not.toBe(200);
  });
});
