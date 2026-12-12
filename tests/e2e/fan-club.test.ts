import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, get, platformDomain, send, type HttpResponse } from "./http";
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
    for (const type of ["fan-club", "membership-card", "presale-codes", "fan-invite", "fan-stories"]) await post(`${builder}/components`, { type });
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
  expect(verify.body).toMatch(/<link rel="stylesheet" href="\/_site\.css\?h=[0-9a-f]+"/);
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

  it("never shows one Fan's parts of a cached page to anyone else (#152)", async () => {
    const fan = await joinOn(main);
    // The same page, in turn, to the Fan, a visitor, and the Fan again: what is cached is only what everyone sees.
    expect((await send(main, "/fan-club", { cookie: fan.cookie })).body).toContain(fanEmail);
    const visitor = await get(main, "/fan-club");
    expect(visitor.body).not.toContain(fanEmail);
    expect(visitor.body).toContain('action="/_fans/sign-in"');
    expect((await send(main, "/fan-club", { cookie: fan.cookie })).body).toContain(fanEmail);
  });

  it("signs the same Fan in on the Artist's other Site, but not on another Artist's", async () => {
    const onTour = await joinOn(tour);
    expect((await send(tour, "/fan-club", { cookie: onTour.cookie })).body).toContain(`Signed in as <strong>${fanEmail}</strong>`);
    // A session from one Artist's Site counts for nothing on another Artist's.
    expect((await send(other, "/fan-club", { cookie: onTour.cookie })).body).not.toContain("Signed in as");

    const fans = await send(adminHost, `${artistPath}/fans`, { cookie });
    // One row: the same Fan, not a second one (the page's data payload repeats the text, so count the rows' links).
    expect(fans.body.match(new RegExp(`<a [^>]*>${fanEmail}</a>`, "g"))).toHaveLength(1);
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

  it("shows the member area only to signed-in Fans: membership card, presale codes and inviting a friend", async () => {
    const code = `PRE${run}`.toUpperCase();
    const added = await post(`${artistPath}/presale-codes/create`, { title: "Belfast presale", code, details: "Opens Friday", link: "https://tickets.example/belfast", showUntil: "2099-12-31" });
    expect(added.headers.location).toMatch(/\/presale-codes\/[0-9a-f-]{36}\?added=1$/);

    // Signed out: sign-in links, and no member content anywhere in the page.
    const signedOut = await get(main, "/fan-club");
    expect(signedOut.body).toContain("Your membership card shows here once you");
    expect(signedOut.body).not.toContain(code);
    expect(signedOut.body).not.toContain('action="/_fans/invite"');

    const fan = await joinOn(main);
    const signedIn = (await send(main, "/fan-club", { cookie: fan.cookie })).body;
    expect(signedIn).toContain(code);
    expect(signedIn).toMatch(/Member number<\/span> <strong>\d+<\/strong>/);
    // Another Artist's Fan session shows nothing of this one's.
    expect((await send(other, "/fan-club", { cookie: fan.cookie })).body).not.toContain(code);

    const friend = `friend-${run}@example.com`;
    const invited = await send(main, "/_fans/invite", { form: { email: friend, returnPath: "/fan-club", invitePage: "/fan-club" }, cookie: fan.cookie, origin: `http://${main}` });
    expect(invited.headers.location).toBe("/fan-club?invite=sent");
    const invitation = await latestLinkFor(friend);
    expect(invitation.pathname).toBe("/fan-club");
    // Signed out, the invite form does nothing.
    const anonymous = await send(main, "/_fans/invite", { form: { email: `x-${friend}`, returnPath: "/fan-club" }, origin: `http://${main}` });
    expect(anonymous.headers.location).toBe("/fan-club");
  });

  it("meets WCAG 2.2 AA for a signed-in Fan, and reads out the invitation's outcome", async () => {
    const fan = await joinOn(main);
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
    });
    try {
      const context = await browser.newContext();
      const [name, value] = fan.cookie.split("=");
      await context.addCookies([{ name, value, domain: main, path: "/" }]);
      const page = await context.newPage();
      const port = baseUrl.port ? `:${baseUrl.port}` : "";
      for (const query of ["?invite=sent", "?invite=invalid", "?story=sent", "?story=photo-alt"]) {
        await page.goto(`${baseUrl.protocol}//${main}${port}/fan-club${query}`);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.map((v) => `${v.id} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`), query).toEqual([]);
        await expect.poll(() => page.evaluate(() => document.activeElement?.className ?? "")).toMatch(/c-fan-(invite|stories)__(notice|error)/);
      }
    } finally {
      await browser.close();
    }
  });

  it("takes a Fan's story with a photo, and shows it only once Staff approve it from the Approval queue", async () => {
    const fan = await joinOn(main);
    const title = `Story ${run}`;
    const bytes = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#884422" } }).jpeg().toBuffer();
    const form = new FormData();
    form.set("authorName", "Sam");
    form.set("title", title);
    form.set("body", "Our first gig.");
    form.set("returnPath", "/fan-club");
    form.set("photo1", new File([new Uint8Array(bytes)], "gig.jpg", { type: "image/jpeg" }));
    form.set("alt1", "The stage from the balcony");
    const sent = await send(main, "/_fans/stories", { multipart: form, cookie: fan.cookie, origin: `http://${main}` });
    expect(sent.headers.location).toBe("/fan-club?story=sent");
    expect((await get(main, "/fan-club")).body).not.toContain(title);

    const queue = await send(adminHost, "/midnight-mango/approvals", { cookie });
    expect(queue.body).toContain(title);
    const storyPath = new RegExp(`href="(/midnight-mango/artists/[0-9a-f-]{36}/fan-stories/[0-9a-f-]{36})"[^>]*>${title}<`).exec(queue.body)![1];
    const review = await send(adminHost, storyPath, { cookie });
    const adminPhoto = /src="([^"]+\/photos\/[0-9a-f-]{36}\/w\d+\.webp)"/.exec(review.body)![1];
    expect((await send(adminHost, adminPhoto, { cookie })).status).toBe(200);
    expect((await send(adminHost, adminPhoto)).status).toBe(404);
    const photoId = /\/photos\/([0-9a-f-]{36})\//.exec(adminPhoto)![1];
    expect((await get(main, `/_fans/stories/${photoId}/w640.webp`)).status).toBe(404);

    const approved = await send(adminHost, `${storyPath}/approve`, { form: { from: "approvals" }, cookie });
    expect(approved.headers.location).toBe("/midnight-mango/approvals?storyApproved=1");
    const shown = (await get(tour, "/fan-club")).body;
    expect(shown).toContain(title);
    expect(shown).toContain('alt="The stage from the balcony"');
    expect((await get(main, `/_fans/stories/${photoId}/w640.webp`)).status).toBe(200);
    // Another Artist's Site doesn't serve it.
    expect((await get(other, `/_fans/stories/${photoId}/w640.webp`)).status).toBe(404);
  });

  it("handles Fans' data requests: the list as CSV, one Fan's data, deleting a Fan, each recorded", async () => {
    const gone = `gone-${run}@example.com`;
    const sentLink = await send(main, "/_fans/sign-in", { form: { email: gone, returnPath: "/" }, origin: `http://${main}` });
    expect(sentLink.status).toBe(303);
    const link = await latestLinkFor(gone);
    await send(main, "/_fans/confirm", { form: { token: link.searchParams.get("token")! }, origin: `http://${main}` });

    const csv = await send(adminHost, `${artistPath}/fans/export`, { method: "POST", cookie });
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.headers["content-disposition"]).toMatch(/^attachment; filename="fans-\d{4}-\d{2}-\d{2}\.csv"$/);
    expect(csv.headers["cache-control"]).toBe("no-store");
    expect(csv.body).toContain(gone);
    // Downloads are forms: never from another site, never signed out.
    expect((await send(adminHost, `${artistPath}/fans/export`, { method: "POST", cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await send(adminHost, `${artistPath}/fans/export`, { method: "POST" })).headers.location).toBe("/midnight-mango/sign-in");

    const list = await send(adminHost, `${artistPath}/fans`, { cookie });
    const fanPath = new RegExp(`href="(/midnight-mango/artists/[0-9a-f-]{36}/fans/[0-9a-f-]{36})"[^>]*>${gone}<`).exec(list.body)![1];
    const json = await send(adminHost, `${fanPath}/export`, { method: "POST", cookie });
    expect(JSON.parse(json.body).account.email).toBe(gone);

    const deleted = await send(adminHost, `${fanPath}/delete/confirm`, { method: "POST", cookie });
    expect(deleted.headers.location).toMatch(new RegExp(`^${artistPath}/fans\\?deleted=\\d+$`));
    const after = await send(adminHost, `${artistPath}/fans`, { cookie });
    expect(after.body).not.toContain(gone);
    for (const what of ["Fan list downloaded", "Fan&#x27;s data downloaded", "Fan deleted"]) expect(after.body).toContain(what);
    expect((await send(adminHost, fanPath, { cookie })).status).toBe(404);
  });

  it("shows the Fans list only to Staff who may see Fans", async () => {
    const signedOut = await send(adminHost, `${artistPath}/fans`);
    expect(signedOut.headers.location).toBe("/midnight-mango/sign-in");
  });
});
