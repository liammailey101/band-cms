import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";
import { addBlankSite } from "./blank-site";

/** A Site's Pages screen (#258): tabs with their own addresses, New Page in the header, Detail layouts as a table in a fixed order. */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("Pages screen", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Pages screen ${run}` })).headers.location as string;
    sitePath = await addBlankSite(artistPath, { name: `pages-${run}`, subdomain: `pages-${run}` });
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("has three tabs, each its own address, and New Page as a header action with its own form", async () => {
    const pages = (await send(adminHost, sitePath, { cookie })).body;
    expect(pages).toMatch(new RegExp(`aria-current="page"[^>]*href="${sitePath}">Pages<`));
    expect(pages).toContain(`href="${sitePath}/layouts"`);
    expect(pages).toContain(`href="${sitePath}/settings"`);
    expect(pages).toMatch(new RegExp(`href="${sitePath}/new">New Page<`));
    expect(pages).not.toContain("Create Page");
    expect(pages).not.toContain("Detail layouts");

    expect((await send(adminHost, `${sitePath}/new`, { cookie })).body).toContain("Create Page");
    const refused = await post(`${sitePath}/pages`, { title: "", slug: "" });
    expect(refused.headers.location).toMatch(new RegExp(`^${sitePath}/new\\?error=`));
    const created = await post(`${sitePath}/pages`, { title: `Tour ${run}`, slug: `tour-${run}` });
    expect(created.headers.location).toMatch(/^\/midnight-mango\/pages\/[0-9a-f-]{36}$/);

    expect((await send(adminHost, `${sitePath}/layouts`, { cookie })).body).toMatch(new RegExp(`aria-current="page"[^>]*href="${sitePath}/layouts">Frame and layouts<`));
    const settings = (await send(adminHost, `${sitePath}/settings`, { cookie })).body;
    expect(settings).toMatch(new RegExp(`aria-current="page"[^>]*href="${sitePath}/settings">Settings<`));
    expect(settings).toContain("Main Site");
  });

  it("lists a Detail layout for every kind of Content in a fixed order, offering Create for missing ones", async () => {
    const order = ["News post layout", "Gig layout", "Release layout", "Photo gallery layout", "Video gallery layout", "Song layout"];
    const before = (await send(adminHost, `${sitePath}/layouts`, { cookie })).body;
    const at = order.map((name) => before.indexOf(name));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(before.match(/>Not created</g)).toHaveLength(6);
    // No tag layouts offered until News has its main layout.
    expect(before).not.toContain("Add a tag layout");

    expect((await post(`${sitePath}/detail-layouts`, { contentType: "news" })).headers.location).toMatch(/^\/midnight-mango\/pages\//);
    const after = (await send(adminHost, `${sitePath}/layouts`, { cookie })).body;
    expect(after.match(/>Not created</g)).toHaveLength(5);
    expect(after).toContain("Add a tag layout for News posts");
    // A refused tag comes back to this tab, with the form open.
    const refused = await post(`${sitePath}/detail-layouts`, { contentType: "news", tag: "live, reviews" });
    expect(refused.headers.location).toMatch(new RegExp(`^${sitePath}/layouts\\?error=`));
    expect((await send(adminHost, refused.headers.location as string, { cookie })).body).toMatch(/<details open=""/);
  });
});
