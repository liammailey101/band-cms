import { and, eq, gt, isNull } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { pages, siteWizards } from "@/db/schema";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Redesign an existing Site with the New Site wizard (#301) against the real
 * app: from the Look screen, through the wizard with the Site's features
 * ticked, to building a direction into the Site's Drafts, with the stand-in
 * creator.
 */
let cookie = "";
let siteId = "";
const path = (location: unknown) => new URL(String(location), "http://x").pathname;

describe("Redesign a Site with the New Site wizard", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    // Files run one at a time: wizards earlier files left with directions open would use up the Workspace's 3 open drafts.
    await getDb().delete(siteWizards).where(gt(siteWizards.directionRounds, 0));
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    const subdomain = `zz-redesign-${Date.now().toString(36)}`;
    await send(adminHost, `/midnight-mango/artists/${artistId}/sites`, { method: "POST", form: { name: `Zz Redesign ${subdomain}`, subdomain }, cookie });
    const artist = await send(adminHost, `/midnight-mango/artists/${artistId}`, { cookie });
    siteId = new RegExp(`href="/midnight-mango/sites/([0-9a-f-]{36})"[^>]*>Pages<span class="sr-only"> of Zz Redesign ${subdomain}<`).exec(artist.body)![1];
  });

  it("starts from the Look screen with the Site's features ticked and builds a direction into its Drafts", async () => {
    const look = (await send(adminHost, `/midnight-mango/sites/${siteId}/look`, { cookie })).body;
    expect(look).toContain("Redesign with the New Site wizard");

    const started = await send(adminHost, `/midnight-mango/sites/${siteId}/look/redesign`, { method: "POST", cookie });
    const wizard = path(started.headers.location).replace(/\/purpose$/, "");
    expect(wizard).toMatch(/^\/midnight-mango\/new-site\/[0-9a-f-]{36}$/);
    // Pressed again, the same redesign carries on.
    expect(path((await send(adminHost, `/midnight-mango/sites/${siteId}/look/redesign`, { method: "POST", cookie })).headers.location)).toBe(`${wizard}/purpose`);

    const purpose = (await send(adminHost, `${wizard}/purpose`, { cookie })).body;
    expect(purpose).toMatch(/Redesign Zz Redesign/);
    await send(adminHost, `${wizard}/purpose/save`, { form: { purpose: "official-site" }, cookie });
    const features = (await send(adminHost, `${wizard}/features`, { cookie })).body;
    // The default Site has News, Gigs, Music, Photos, Videos, About and Search Pages.
    const ticked = (features.match(/<input[^>]*name="features"[^>]*>/g) ?? []).filter((input) => input.includes("checked")).map((input) => /value="([^"]+)"/.exec(input)![1]);
    expect(ticked).toEqual(["news", "gigs", "releases", "photos", "videos", "about", "search"]);

    await send(adminHost, `${wizard}/check/save`, { method: "POST", cookie });
    await send(adminHost, `${wizard}/directions/ask`, { method: "POST", cookie });
    const directions = (await send(adminHost, `${wizard}/directions`, { cookie })).body;
    const directionId = /\/directions\/([0-9a-f-]{36})\/build/.exec(directions)![1];

    const build = (await send(adminHost, `${wizard}/directions/${directionId}/build`, { cookie })).body;
    expect(build).toContain("Every Page keeps its address");
    expect(build).not.toContain("What it costs");

    const built = await send(adminHost, `${wizard}/directions/${directionId}/build/redesign`, { method: "POST", cookie });
    expect(String(built.headers.location)).toMatch(new RegExp(`/sites/${siteId}/design/[0-9a-f-]{36}\\?built=redesign$`));
    const refine = (await send(adminHost, String(built.headers.location), { cookie })).body;
    expect(refine).toContain("Visitors see the Site as it was until you publish them.");

    const news = await getDb().select().from(pages).where(and(eq(pages.siteId, siteId), eq(pages.path, "/news"), isNull(pages.detailOf)));
    expect(news[0].draft?.path).toBe("/news");
    expect(news[0].publishedAt).not.toBeNull();
  });
});
