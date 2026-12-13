import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import sharp from "sharp";
import { getDb } from "@/db/client";
import { componentInstances, pages, socialAccounts, socialFeedPosts } from "@/db/schema";
import { mediaKeys, mediaStorage } from "@/media/storage";
import { encryptSecret } from "@/security/secrets";
import { adminOrigin, inBrowser, siteOrigin } from "./browser";
import { get, platformDomain, send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/**
 * Social accounts and Social posts against the real app, with Meta not set
 * up (no META_APP_ID): the screen explains what's needed and the callback
 * refuses states it doesn't know. A connected account is put in place
 * through the app's own modules, as connecting needs Meta; connecting and
 * posting with a stand-in for Meta are in src/social/*.test.ts.
 */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";

const post = (path: string, form: Record<string, string> = {}) => send(adminHost, path, { method: "POST", form, cookie });

describe("Social accounts", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Social ${run}` })).headers.location as string;
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("shows the Artist's Social accounts screen, linked from the admin", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const firstArtist = /href="(\/midnight-mango\/artists\/[0-9a-f-]{36})"/.exec(home.body)![1];
    const page = await send(adminHost, `${firstArtist}/social`, { cookie });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Facebook and Instagram");
    expect(page.body).toContain("Connect TikTok");
    expect((await post(`${firstArtist}/social/tiktok/connect`)).headers.location).toMatch(/\/social\?error=social-/);
    expect((await post(`${firstArtist}/social/meta/connect`)).headers.location).toMatch(/\/social\?error=social-/);
  });

  it("refuses a callback for a connection it never started", async () => {
    expect((await send(adminHost, "/_social/meta/callback?state=made-up&code=x")).status).toBe(404);
    expect((await send(adminHost, "/_social/tiktok/callback?state=made-up&code=x")).status).toBe(404);
  });

  it("offers a Social post when publishing, once the Main Site is on Plus and an account is connected", async () => {
    const artistId = artistPath.split("/").at(-1)!;
    await post(`${artistPath}/sites`, { name: `Social ${run}`, subdomain: `social-${run}` });
    const billing = await send(adminHost, "/midnight-mango/billing", { cookie });
    const siteId = new RegExp(`<form[^>]*>(?:(?!</form>).)*?name="site" value="([^"]+)"(?:(?!</form>).)*?Plan for Social ${run}`, "s").exec(billing.body)![1];
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "plus" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
    await getDb().insert(socialAccounts).values({ artistId, network: "facebook", externalId: "e2e-page", name: "E2E Page", accessTokenEncrypted: encryptSecret("not-a-real-token") });

    const newsPath = (await post(`${artistPath}/news/create`, { title: "Social news" })).headers.location as string;
    const screen = await send(adminHost, newsPath, { cookie });
    expect(screen.body).toContain("Social post");
    expect(screen.body).toContain("Post to Facebook (E2E Page)");

    const social = await send(adminHost, `${artistPath}/social`, { cookie });
    expect(social.body).toContain("Default networks");
    expect(social.body).toContain("Nothing posted yet.");
    expect((await post(`${artistPath}/social/defaults`, {})).headers.location).toBe(`${artistPath}/social?defaults=1`);
    expect((await send(adminHost, newsPath, { cookie })).body).not.toMatch(/name="socialNetworks" value="facebook" checked/);

    // Published, it can be posted again; scheduled for later, so nothing reaches Facebook from here.
    const cover = await uploadReadyPhoto(cookie, artistPath);
    expect((await post(`${newsPath}/publish`, { title: "Social news", slug: "", summary: "Big news.", body: "Hello.", coverImage: cover, tags: "", author: "", goLiveAt: "" })).headers.location).toBe(`${newsPath}?published=1`);
    const item = newsPath.split("/").at(-1)!;
    const again = `${artistPath}/social/post?type=news&item=${item}`;
    expect((await send(adminHost, newsPath, { cookie })).body).toContain("Post again");
    expect((await send(adminHost, again, { cookie })).status).toBe(200);
    const scheduled = await post(`${artistPath}/social/post/send?type=news&item=${item}`, { socialNetworks: "facebook", "socialText-facebook": "Tonight!", socialSendAt: "2099-06-01T09:00" });
    expect(scheduled.headers.location).toBe(`${artistPath}/social?posted=scheduled#social-log`);
    const log = (await send(adminHost, `${artistPath}/social`, { cookie })).body;
    const scheduledPath = new RegExp(`href="(${artistPath}/social/posts/[0-9a-f-]{36})"`).exec(log)![1];
    expect((await post(`${scheduledPath}/save`, { sendAt: "2099-06-02T10:00", "socialText-facebook": "Tomorrow night!" })).headers.location).toBe(`${artistPath}/social?changed=1#social-log`);
    expect((await send(adminHost, scheduledPath, { cookie })).body).toContain("Tomorrow night!");

    await inBrowser(cookie, async (page) => {
      for (const path of [newsPath, `${artistPath}/social`, again, scheduledPath]) {
        await page.goto(`${adminOrigin()}${path}`);
        await page.waitForLoadState("networkidle");
        const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(axe.violations.map((v) => `${path}: ${v.id}`)).toEqual([]);
      }
    });
    expect((await post(`${scheduledPath}/cancel`)).headers.location).toBe(`${artistPath}/social?cancelled=1#social-log`);
    expect((await send(adminHost, scheduledPath, { cookie })).status).toBe(404);

    // The Social feed: a copied Instagram post (copying needs Instagram; see src/social/feed.test.tsx) shown on the live home Page.
    const db = getDb();
    const [feedPost] = await db
      .insert(socialFeedPosts)
      .values({ artistId, externalId: `e2e-${run}`, caption: "Soundcheck at the Ulster Hall", mediaType: "IMAGE", permalink: "https://www.instagram.com/p/e2e/", postedAt: new Date(), width: 640, height: 640, fetchedAt: new Date() })
      .returning();
    await mediaStorage().put(mediaKeys.feedImage(artistId, feedPost.id), new Uint8Array(await sharp({ create: { width: 640, height: 640, channels: 3, background: "#369" } }).webp().toBuffer()));
    const [home] = await db.select().from(pages).where(and(eq(pages.siteId, siteId), eq(pages.path, "/")));
    await db.insert(componentInstances).values({ pageId: home.id, position: 900, type: "social-feed", props: { heading: "On Instagram", layout: "grid", count: 6 } });
    const siteHost = `social-${run}.${platformDomain}`;
    const live = await get(siteHost, "/");
    expect(live.body).toContain('alt="Instagram post: Soundcheck at the Ulster Hall (opens Instagram)"');
    const image = await get(siteHost, `/_social-feed/${feedPost.id}`);
    expect(image.status).toBe(200);
    expect(image.headers["content-type"]).toBe("image/webp");
    await inBrowser(cookie, async (page) => {
      await page.goto(`${siteOrigin(siteHost)}/`);
      await page.waitForLoadState("networkidle");
      const axe = await new AxeBuilder({ page }).include(".c-social-feed").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => v.id)).toEqual([]);
    });

    // Moving to Standard lists the feed among what stops; afterwards visitors no longer see it.
    const confirm = (await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard" })).headers.location as string;
    expect((await send(adminHost, confirm, { cookie })).body).toContain("Social feed on the Page");
    await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard", confirm: "1" });
    expect((await get(siteHost, "/")).body).not.toContain("c-social-feed");
  });
});
