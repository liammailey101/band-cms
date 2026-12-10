import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send, type HttpResponse } from "./http";
import { adminHost, latestLinkFor, signInAs } from "./outbox";

/**
 * Fans join an Artist's Fan club on one Site by an emailed link, sign in on
 * its other Sites as the same Fan, and are a separate Fan on another Artist.
 */
const run = Date.now().toString(36);
const fanEmail = `fan-${run}@example.com`;
let cookie = "";
const artistPaths: string[] = [];

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

/** An Artist with a Site per subdomain, each with a published /fan-club Page holding the Fan club Component. */
async function givenArtistWithFanClub(name: string, subdomains: string[]) {
  const artistPath = (await post("/midnight-mango/artists", { name })).headers.location as string;
  artistPaths.push(artistPath);
  for (const subdomain of subdomains) await post(`${artistPath}/sites`, { name: subdomain, subdomain });
  const artistPage = (await send(adminHost, artistPath, { cookie })).body;
  const sitePaths = [...artistPage.matchAll(/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/g)].map((m) => m[1]);
  for (const sitePath of new Set(sitePaths)) {
    const builder = (await post(`${sitePath}/pages`, { title: "Fan club", slug: "fan-club" })).headers.location as string;
    await post(`${builder}/components`, { type: "fan-club" });
    await post(`${builder}/publish`);
  }
  return artistPath;
}

function fanCookie(res: HttpResponse) {
  const pair = [res.headers["set-cookie"] ?? []].flat().find((c) => c.startsWith("bc_fan="));
  return pair?.split(";")[0] ?? "";
}

/** Ask for a link on a Site, open it, press Sign in: the redirect and the Fan's cookie. */
async function joinOn(host: string, form: Record<string, string> = {}) {
  const sent = await send(host, "/_fans/sign-in", { form: { email: fanEmail, returnPath: "/fan-club", ...form }, origin: `http://${host}` });
  expect(sent.status).toBe(303);
  expect(sent.headers.location).toBe("/fan-club?fan=sent");
  const link = await latestLinkFor(fanEmail);
  expect(link.host.split(":")[0]).toBe(host);
  const verify = await get(host, link.pathname + link.search);
  expect(verify.status).toBe(200);
  expect(verify.body).toContain('action="/_fans/confirm"');
  const confirmed = await send(host, "/_fans/confirm", { form: { token: link.searchParams.get("token")! }, origin: `http://${host}` });
  return { location: confirmed.headers.location as string, cookie: fanCookie(confirmed) };
}

describe("Fan club", () => {
  const main = `fans-${run}.${platformDomain}`;
  const tour = `fans-${run}-tour.${platformDomain}`;
  const other = `fans-${run}-other.${platformDomain}`;
  let artistPath = "";

  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = await givenArtistWithFanClub(`Fan Artist ${run}`, [`fans-${run}`, `fans-${run}-tour`]);
    await givenArtistWithFanClub(`Other Fan Artist ${run}`, [`fans-${run}-other`]);
  });

  afterAll(async () => {
    for (const path of artistPaths) await post(`${path}/remove/confirm`);
  });

  it("lets a visitor join by emailed link, with their email opt-in recorded, and sign out", async () => {
    const page = await get(main, "/fan-club");
    expect(page.body).toContain('action="/_fans/sign-in"');
    expect(page.body).not.toMatch(/name="optIn"[^>]*checked/);

    const joined = await joinOn(main, { optIn: "1" });
    expect(joined.location).toBe("/fan-club?fan=signed-in");
    expect(joined.cookie).toMatch(/^bc_fan=.+/);
    const signedIn = await send(main, "/fan-club?fan=signed-in", { cookie: joined.cookie });
    expect(signedIn.body).toContain(`Signed in as <strong>${fanEmail}</strong>`);
    expect(signedIn.body).toContain("signed in to the fan club.");

    const fans = await send(adminHost, `${artistPath}/fans`, { cookie });
    expect(fans.status).toBe(200);
    expect(fans.body).toContain(fanEmail);
    expect(fans.body).toMatch(/Yes, agreed /);

    const out = await send(main, "/_fans/sign-out", { form: { returnPath: "/fan-club" }, cookie: joined.cookie, origin: `http://${main}` });
    expect(out.headers.location).toBe("/fan-club?fan=signed-out");
    expect(fanCookie(out)).toBe("bc_fan=");
    expect((await send(main, "/fan-club", { cookie: joined.cookie })).body).not.toContain("Signed in as");
  });

  it("signs the same Fan in on the Artist's other Site, but not on another Artist's", async () => {
    const onTour = await joinOn(tour);
    expect((await send(tour, "/fan-club", { cookie: onTour.cookie })).body).toContain(`Signed in as <strong>${fanEmail}</strong>`);
    // A session from one Artist's Site counts for nothing on another Artist's.
    expect((await send(other, "/fan-club", { cookie: onTour.cookie })).body).not.toContain("Signed in as");

    const fans = await send(adminHost, `${artistPath}/fans`, { cookie });
    // One row: the same Fan, not a second one (the page's data payload repeats the text, so count table cells).
    expect(fans.body.match(new RegExp(`<td[^>]*>${fanEmail}</td>`, "g"))).toHaveLength(1);
  });

  it("makes the same email a separate Fan of another Artist", async () => {
    const elsewhere = await joinOn(other);
    expect(elsewhere.location).toBe("/fan-club?fan=signed-in");
    const otherPath = artistPaths[1];
    const fans = await send(adminHost, `${otherPath}/fans`, { cookie });
    expect(fans.body).toContain(fanEmail);
    expect(fans.body).not.toMatch(/Yes, agreed /);
  });

  it("refuses used links, bad addresses and forms from other sites", async () => {
    const link = await latestLinkFor(fanEmail);
    const again = await send(other, "/_fans/confirm", { form: { token: link.searchParams.get("token")! }, origin: `http://${other}` });
    expect(again.headers.location).toBe("/_fans/verify?failed=1");
    expect((await get(other, "/_fans/verify?failed=1")).body).toContain("expired or was already used");

    const bad = await send(main, "/_fans/sign-in", { form: { email: "nope", returnPath: "//evil.example" }, origin: `http://${main}` });
    expect(bad.headers.location).toBe("/?fan=invalid");
    const shown = await get(main, "/fan-club?fan=invalid");
    expect(shown.body).toContain('aria-invalid="true"');

    const foreign = await send(main, "/_fans/sign-in", { form: { email: fanEmail }, origin: "https://evil.example" });
    expect(foreign.status).toBe(403);
  });

  it("shows the Fans list only to Staff who may see Fans", async () => {
    const signedOut = await send(adminHost, `${artistPath}/fans`);
    expect(signedOut.headers.location).toBe("/midnight-mango/sign-in");
  });
});
