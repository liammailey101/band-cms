import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setSitePlan, whatStopsOnStandard } from "../billing/plan";
import { feedAltText, SocialFeed, socialFeedComponent } from "../components/social-feed";
import type { ComponentContext } from "../components/definition";
import { componentInstances, pages, socialAccounts, socialFeedPosts } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { encryptSecret } from "../security/secrets";
import { socialFeedImageResponse } from "../sites/social-feed-route";
import { feedImageOf, feedPostsOf, FEED_KEEP, refreshAllSocialFeeds, refreshSocialFeed, type InstagramFeedGateway, type InstagramPost } from "./feed";
import { SocialNetworkError } from "./network-error";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");
let storage: MediaStorage;
let jpeg: Uint8Array;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-feed-")));
  jpeg ??= new Uint8Array(await sharp({ create: { width: 1080, height: 1080, channels: 3, background: "#c33" } }).jpeg().toBuffer());
});

function igPost(n: number, extra: Partial<InstagramPost> = {}): InstagramPost {
  return {
    id: `ig-${n}`,
    caption: `Post ${n}\nmore`,
    mediaType: "IMAGE",
    imageUrl: `https://cdn.instagram.test/${n}.jpg`,
    permalink: `https://www.instagram.com/p/${n}/`,
    postedAt: new Date(Date.UTC(2026, 11, n)),
    ...extra,
  };
}

function fakeGateway(posts: InstagramPost[] | SocialNetworkError): InstagramFeedGateway & { fetched: string[] } {
  const fetched: string[] = [];
  return {
    fetched,
    async recentPosts() {
      if (posts instanceof SocialNetworkError) throw posts;
      return posts;
    },
    async fetchImage(url) {
      fetched.push(url);
      if (url.includes("broken")) throw new SocialNetworkError("unavailable", "404");
      return jpeg;
    },
  };
}

async function given(options: { plus?: boolean; instagram?: boolean } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  if (options.plus ?? true) await setSitePlan(db, workspace.id, site.id, "plus", null);
  if (options.instagram ?? true) {
    await db.insert(socialAccounts).values({ artistId: artist.id, network: "instagram", externalId: "ig-user", name: "@theundertones", accessTokenEncrypted: encryptSecret("page-token") });
  }
  return { workspace, artist, site };
}

describe("copying an Artist's Instagram posts", () => {
  it("copies new posts as resized WebP images, newest first, and serves them only on the Artist's Plus Sites", async () => {
    const { artist, workspace, site } = await given();
    const gateway = fakeGateway([igPost(3), igPost(2, { mediaType: "VIDEO" })]);
    expect(await refreshSocialFeed(db, artist.id, gateway, { now, storage })).toEqual({ added: 2, removed: 0 });

    const posts = await feedPostsOf(db, artist.id, 12);
    expect(posts.map((p) => p.caption)).toEqual(["Post 3\nmore", "Post 2\nmore"]);
    expect(posts[0]).toMatchObject({ width: 640, height: 640, permalink: "https://www.instagram.com/p/3/" });
    const image = await feedImageOf(db, artist.id, posts[0].id, storage);
    expect((await sharp(image!).metadata()).format).toBe("webp");

    const response = await socialFeedImageResponse(new Request("http://undertones.bandcms.localhost/_social-feed/x", { headers: { host: "undertones.bandcms.localhost:3000" } }), posts[0].id, { db, storage, platform: "bandcms.localhost" });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");

    // Another Artist's Site doesn't serve it.
    const other = await givenArtist(db, { workspaceId: (await givenWorkspace(db)).id, name: "Other" });
    expect(await feedImageOf(db, other.id, posts[0].id, storage)).toBeNull();
    const elsewhere = await socialFeedImageResponse(new Request("http://x/", { headers: { host: "nobody.bandcms.localhost" } }), posts[0].id, { db, storage, platform: "bandcms.localhost" });
    expect(elsewhere.status).toBe(404);

    // Nor does the Site once it is on Standard (the Component shows nothing there).
    await setSitePlan(db, workspace.id, site.id, "standard", null);
    const standard = await socialFeedImageResponse(new Request("http://x/", { headers: { host: "undertones.bandcms.localhost" } }), posts[0].id, { db, storage, platform: "bandcms.localhost" });
    expect(standard.status).toBe(404);
  });

  it("keeps changed captions, drops posts no longer among the newest with their images, and skips images it can't fetch", async () => {
    const { artist } = await given();
    await refreshSocialFeed(db, artist.id, fakeGateway([igPost(2), igPost(1)]), { now, storage });
    const [old] = await db.select().from(socialFeedPosts).where(eq(socialFeedPosts.externalId, "ig-1"));

    const gateway = fakeGateway([igPost(4, { imageUrl: "https://cdn.instagram.test/broken.jpg" }), igPost(3), igPost(2, { caption: "Edited" })]);
    expect(await refreshSocialFeed(db, artist.id, gateway, { now, storage })).toEqual({ added: 1, removed: 1 });
    expect((await feedPostsOf(db, artist.id, 12)).map((p) => p.caption)).toEqual(["Post 3\nmore", "Edited"]);
    expect(await storage.get(`${artist.id}/${old.id}/feed.webp`)).toBeNull();
    expect(gateway.fetched).not.toContain("https://cdn.instagram.test/2.jpg");
  });

  it("shows only links to Instagram itself, from the newest twelve posts", async () => {
    const { artist } = await given();
    const many = Array.from({ length: 15 }, (_, i) => igPost(20 - i));
    await refreshSocialFeed(db, artist.id, fakeGateway([igPost(30, { permalink: "javascript:alert(1)" }), igPost(29, { permalink: "https://evil.test/p" }), ...many]), { now, storage });
    const posts = await feedPostsOf(db, artist.id, 20);
    expect(posts).toHaveLength(FEED_KEEP - 2);
    expect(posts.every((p) => p.permalink.startsWith("https://www.instagram.com/"))).toBe(true);
  });

  it("does nothing for an Artist without a Plus Site or a connected Instagram account", async () => {
    const standard = await given({ plus: false });
    const gateway = fakeGateway([igPost(1)]);
    expect(await refreshSocialFeed(db, standard.artist.id, gateway, { now, storage })).toEqual({ added: 0, removed: 0 });
    expect(gateway.fetched).toEqual([]);
  });

  it("marks both Meta networks for reconnecting when Instagram refuses the token, and the job carries on with other Artists", async () => {
    const { artist } = await given();
    const result = await refreshAllSocialFeeds(db, fakeGateway(new SocialNetworkError("auth", "expired")), { now, storage });
    expect(result).toEqual({ artists: 1, failed: 1 });
    const [account] = await db.select().from(socialAccounts).where(eq(socialAccounts.artistId, artist.id));
    expect(account.needsReconnectSince).not.toBeNull();
  });
});

describe("the Social feed Component", () => {
  const props = { heading: "On Instagram", layout: "grid" as const, count: 6 };

  it("lists posts as links to Instagram with alt text from the caption", () => {
    const post = { id: "p1", caption: "New single out Friday\n#punk", mediaType: "IMAGE", permalink: "https://www.instagram.com/p/1/", postedAt: now, width: 640, height: 640 };
    const html = renderToStaticMarkup(<SocialFeed {...props} data={{ plus: true, posts: [post], samples: false }} />);
    expect(html).toContain('href="https://www.instagram.com/p/1/"');
    expect(html).toContain('src="/_social-feed/p1"');
    expect(html).toContain('alt="Instagram post: New single out Friday (opens Instagram)"');
    expect(feedAltText({ caption: "", mediaType: "VIDEO", postedAt: now })).toMatch(/^Instagram video from /);
  });

  it("shows nothing to visitors on a Standard Site or before any posts are copied, and Sample posts under a note in previews", async () => {
    expect(renderToStaticMarkup(<SocialFeed {...props} data={{ plus: false, posts: [], samples: false }} />)).toBe("");
    const { artist, site } = await given({ plus: false });
    const context = (isPreview: boolean) => ({ db, artistId: artist.id, siteId: site.id, isPreview, now }) as unknown as ComponentContext;
    expect(await socialFeedComponent.load!(props, context(false))).toMatchObject({ posts: [], samples: false });
    const data = await socialFeedComponent.load!(props, context(true));
    expect(data).toMatchObject({ plus: false, samples: true });
    const html = renderToStaticMarkup(<SocialFeed {...props} data={data as Parameters<typeof SocialFeed>[0]["data"]} />);
    expect(html).toContain("needs this Site to be on the Plus Plan");
    expect(html.match(/<img /g)).toHaveLength(6);
    expect(html).toContain("data:image/svg+xml");
    expect(html).not.toContain("/_social-feed/");
  });

  it("loads posts only when the Site is on Plus", async () => {
    const { artist, site } = await given({ plus: false });
    await db.insert(socialFeedPosts).values({ artistId: artist.id, externalId: "ig-1", caption: "Hi", mediaType: "IMAGE", permalink: "https://www.instagram.com/p/1/", postedAt: now, width: 640, height: 640, fetchedAt: now });
    const context = { db, artistId: artist.id, siteId: site.id, isPreview: false } as unknown as ComponentContext;
    expect(await socialFeedComponent.load!(props, context)).toMatchObject({ plus: false, posts: [] });
  });

  it("is listed when moving a Site to Standard, for each live Page that shows it", async () => {
    const { site } = await given();
    const [page] = await db.insert(pages).values({ siteId: site.id, path: "/instagram", title: "Instagram", publishedAt: now }).returning();
    await db.insert(componentInstances).values({ pageId: page.id, position: 0, type: "social-feed", props });
    const stops = await whatStopsOnStandard(db, site.id);
    expect(stops).toContainEqual({ feature: "Social feed", stops: ["Social feed on the Page Instagram (/instagram)"] });
  });
});
