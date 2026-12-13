import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";
import { readZip } from "../zip";

/** A Workspace owner manages Artists and Sites against the real app on the seeded database. */
const ownerEmail = "owner@midnightmango.test";
const run = Date.now().toString(36);

let cookie = "";

function post(pathname: string, form: Record<string, string> = {}) {
  return send(adminHost, pathname, { method: "POST", form, cookie });
}

describe("Workspace owner adds Artists and Sites", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", ownerEmail);
  });

  it("adds an Artist with two Sites, each live at its own address, then removes it", async () => {
    const created = await post("/midnight-mango/artists", { name: `E2E Artist ${run}` });
    expect(created.status).toBe(303);
    const artistPath = created.headers.location as string;
    expect(artistPath).toMatch(/^\/midnight-mango\/artists\/[0-9a-f-]{36}$/);

    for (const subdomain of [`e2e-${run}`, `e2e-${run}-tour`]) {
      const added = await post(`${artistPath}/sites`, { name: `Site ${subdomain}`, subdomain });
      expect(added.headers.location).toBe(artistPath);
      const home = await get(`${subdomain}.${platformDomain}`, "/");
      expect(home.status).toBe(200);
    }

    const renamed = await post(`${artistPath}/rename`, { name: `E2E Renamed ${run}` });
    expect(renamed.headers.location).toBe(artistPath);
    const page = await send(adminHost, artistPath, { cookie });
    expect(page.body).toContain(`E2E Renamed ${run}`);
    expect(page.body).toContain(`e2e-${run}-tour.${platformDomain}`);

    const taken = await post(`${artistPath}/sites`, { name: "Again", subdomain: `e2e-${run}` });
    expect(taken.headers.location).toBe(`${artistPath}?form=site&error=address-taken&field=subdomain`);

    const removed = await post(`${artistPath}/remove/confirm`);
    expect(removed.headers.location).toBe("/midnight-mango");
    expect((await get(`e2e-${run}.${platformDomain}`, "/")).status).toBe(404);
  });

  it("starts a Site from each Base template, with every Page live", async () => {
    const created = await post("/midnight-mango/artists", { name: `E2E Template ${run}` });
    const artistPath = created.headers.location as string;
    const screen = (await send(adminHost, artistPath, { cookie })).body;
    for (const [template, name] of [["photo-hero", "Photo hero"], ["release-spotlight", "Release spotlight"], ["dark-stage", "Dark stage"], ["live-film", "Live film"], ["sidebar", "Sidebar"]]) {
      expect(screen).toContain(name);
      const subdomain = `e2e-${run}-${template}`;
      expect((await post(`${artistPath}/sites`, { name, subdomain, template })).headers.location).toBe(artistPath);
      for (const path of ["/", "/news", "/gigs", "/releases", "/photos", "/videos", "/about", "/search"]) {
        const page = await get(`${subdomain}.${platformDomain}`, path);
        expect(page.status, `${template} ${path}`).toBe(200);
        expect(page.body, `${template} ${path}`).toContain('href="/releases"');
      }
    }
    expect((await post(`${artistPath}/sites`, { name: "Odd", subdomain: `e2e-${run}-odd`, template: "nope" })).headers.location).toBe(`${artistPath}?form=site&error=template-unknown&field=template`);
    await post(`${artistPath}/remove/confirm`);
  });

  it("downloads an Artist's full export as a .zip archive", async () => {
    const created = await post("/midnight-mango/artists", { name: `E2E Export ${run}` });
    const artistPath = created.headers.location as string;
    expect((await send(adminHost, artistPath, { cookie })).body).toContain("Download export");

    const exported = await post(`${artistPath}/export`);
    expect(exported.status).toBe(200);
    expect(exported.headers["content-type"]).toBe("application/zip");
    expect(exported.headers["content-disposition"]).toMatch(new RegExp(`^attachment; filename="e2e-export-${run}-export-\\d{4}-\\d{2}-\\d{2}\\.zip"$`));
    expect(exported.headers["cache-control"]).toBe("no-store");
    const files = readZip(exported.bytes);
    expect(JSON.parse(files.get("artist.json")!.toString("utf8"))).toMatchObject({ name: `E2E Export ${run}` });
    expect(JSON.parse(files.get("content/gigs.json")!.toString("utf8"))).toEqual([]);
    expect((await send(adminHost, `${artistPath}/export`, { method: "POST", cookie, origin: "https://evil.example" })).status).toBe(403);

    await post(`${artistPath}/remove/confirm`);
  });

  it("refuses Artist changes from signed-out visitors and other sites", async () => {
    const signedOut = await send(adminHost, "/midnight-mango/artists", { form: { name: "Nope" } });
    expect(signedOut.headers.location).toBe("/midnight-mango/sign-in");

    const foreign = await send(adminHost, "/midnight-mango/artists", {
      form: { name: "Nope" },
      cookie,
      origin: "https://evil.example",
    });
    expect(foreign.status).toBe(403);
  });

  it("shows not-found for an Artist that is not in the Workspace", async () => {
    const res = await send(adminHost, "/midnight-mango/artists/00000000-0000-0000-0000-000000000000", { cookie });
    expect(res.status).toBe(404);
  });
});
