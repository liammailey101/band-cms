import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPublishable, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { defineComponent } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { ComponentRegistry } from "../components/registry";
import { createNewsPost, publishNewsPost, saveNewsDraft } from "../content/news";
import { fans } from "../db/schema";
import { addComponent, createPage, publishPage } from "../page-builder/page-builder";
import { z } from "zod";
import { artistCacheVersion, cacheEntryLife, nextScheduledChange, PageCache, queryKey, WatchedQuery } from "./page-cache";
import { eq, sql } from "drizzle-orm";
import { artists, workspaces } from "../db/schema";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  return { owner, artist, site, other };
}

describe("the Artist's cache version (#152)", () => {
  it("goes up whenever anything a Site shows changes, for that Artist only", async () => {
    const { owner, artist, site, other } = await givenSite();
    const versions = async () => [await artistCacheVersion(db, artist.id), await artistCacheVersion(db, other.id)];
    const [start, otherStart] = await versions();

    const post = await createNewsPost(db, owner, artist.id, { title: "Tour news" });
    const [afterPost] = await versions();
    expect(afterPost).toBeGreaterThan(start);

    // Through a Page's Components, which name only their Page.
    const page = await createPage(db, owner, site.id, { title: "News", slug: "news" });
    const [afterPage] = await versions();
    await addComponent(db, owner, page.id, "rich-text");
    await publishPage(db, owner, page.id);
    const [afterPublish] = await versions();
    expect(afterPage).toBeGreaterThan(afterPost);
    expect(afterPublish).toBeGreaterThan(afterPage);

    await db.update(artists).set({ name: "The Undertones (band)" }).where(eq(artists.id, artist.id));
    const [afterRename, otherNow] = await versions();
    expect(afterRename).toBeGreaterThan(afterPublish);
    expect(otherNow).toBe(otherStart);
    void post;
  });

  it("goes up for every Artist of a Workspace that is renamed, whose name the legal pages may show", async () => {
    const { artist, other } = await givenSite();
    const [before, otherBefore] = [await artistCacheVersion(db, artist.id), await artistCacheVersion(db, other.id)];
    const [row] = await db.select({ workspaceId: artists.workspaceId }).from(artists).where(eq(artists.id, artist.id));
    await db.update(workspaces).set({ name: "Midnight Mango Ltd" }).where(eq(workspaces.id, row.workspaceId));
    expect(await artistCacheVersion(db, artist.id)).toBeGreaterThan(before);
    expect(await artistCacheVersion(db, other.id)).toBeGreaterThan(otherBefore);
  });

  it("stays put when a Fan joins, which no cached page shows", async () => {
    const { artist } = await givenSite();
    const before = await artistCacheVersion(db, artist.id);
    await db.insert(fans).values({ artistId: artist.id, email: "fan@x.test", memberNumber: 1 });
    await db.update(artists).set({ lastMemberNumber: 1 }).where(eq(artists.id, artist.id));
    expect(await artistCacheVersion(db, artist.id)).toBe(before);
  });
});

/** Tables with an Artist, Site or Page that no Site page shows, so changing them leaves cached pages as they are. */
const NOT_SHOWN_ON_SITES = [
  "approvals", "artist_roles", "bandsintown_connections", "content_imports", "custom_css_attempts", "enquiries", "enquiry_attempts",
  "fan_data_requests", "fan_invites", "help_requests", "fan_sign_in_links", "fan_story_photos", "fans", "mailing_sign_up_attempts", "media_item_tags",
  "media_tag_suggestions", "media_tags", "preview_links", "attention_flags", "attention_dirty", "attention_checks",
  "social_accounts", "social_connections", "social_posts", "social_post_requests",
  // Site analytics change on every view and are never shown on Sites: a cache trigger would empty the page cache each time.
  "analytics_visitors", "analytics_days", "analytics_pages", "analytics_referrers", "analytics_actions", "analytics_social_visits",
  // Shown only by design preview links, which are never cached.
  "design_sessions",
  "design_directions",
  "design_steps",
  "design_brief_images",
  "site_wizards", // the New Site wizard: admin only
  "design_reference_sites",
  // Paying for the AI site creator: admin only.
  "ai_purchases",
  "ai_purchase_asks",
  // Each model call the AI site creator makes: Platform admin only.
  "ai_calls",
];

describe("tables Site pages read (#152)", () => {
  it("each count their changes, unless listed as not shown on Sites", async () => {
    const owned = await db.execute<{ table_name: string }>(sql`
      select distinct table_name from information_schema.columns
      where table_schema = 'public' and column_name in ('artist_id', 'site_id', 'page_id') and table_name <> 'artist_cache_versions'`);
    const counted = await db.execute<{ table_name: string }>(sql`
      select distinct event_object_table as table_name from information_schema.triggers where action_statement like '%bump_artist_cache_version%'`);
    const countedNames = new Set(counted.rows.map((row) => row.table_name));
    const uncounted = owned.rows.map((row) => row.table_name).filter((name) => !countedNames.has(name) && !NOT_SHOWN_ON_SITES.includes(name));
    expect(uncounted.sort()).toEqual([]);
  });
});

describe("when a scheduled change is due (#152)", () => {
  it("is the next scheduled News post going live, so a cached page never hides it past its time", async () => {
    const { owner, artist } = await givenSite();
    expect(await nextScheduledChange(db, artist.id, now)).toBeNull();
    const post = await createNewsPost(db, owner, artist.id, { title: "Coming soon" });
    await saveNewsDraft(db, owner, artist.id, post.id, { title: "Coming soon", slug: "", summary: "Soon", body: "Soon", coverImage: "", tags: "", author: "" });
    await givenPublishable(db, "news", artist.id, post.id);
    const goLiveAt = new Date("2026-12-10T18:00:00Z");
    await publishNewsPost(db, owner, artist.id, post.id, { goLiveAt, now });

    expect(await nextScheduledChange(db, artist.id, now)).toEqual(goLiveAt);
    // Kept until then, when that is soon.
    const soon = new Date(now.getTime() + 2 * 60_000);
    expect(cacheEntryLife(now, soon)).toEqual(soon);
    // Never longer than a few minutes, whatever is scheduled.
    expect(cacheEntryLife(now, null).getTime() - now.getTime()).toBe(5 * 60_000);
  });
});

describe("the page cache (#152)", () => {
  it("gives back what was stored under the same key until it expires, and keeps only the most recent entries", () => {
    const cache = new PageCache<string>(2);
    const later = new Date(now.getTime() + 60_000);
    cache.set("a", "home", later);
    expect(cache.get("a", now)).toBe("home");
    expect(cache.get("a", later)).toBeUndefined();

    cache.set("a", "home", later);
    cache.set("b", "news", later);
    cache.get("a", now);
    cache.set("c", "gigs", later);
    expect(cache.get("b", now)).toBeUndefined();
    expect(cache.get("a", now)).toBe("home");
  });
});

describe("loading a page's data for the cache (#152)", () => {
  const schema = z.object({});
  const registry = new ComponentRegistry([
    defineComponent<Record<string, never>, string>({ type: "shared", name: "Shared", description: "", schema, defaults: {}, fields: [], classNames: [], render: () => null, load: async (_, c) => `for everyone on ${c.basePath}` }),
    defineComponent<Record<string, never>, string>({ type: "fan-only", name: "Fan only", description: "", schema, defaults: {}, fields: [], classNames: [], render: () => null, load: async (_, c) => (c.fan ? "member" : "visitor") }),
    defineComponent<Record<string, never>, string>({ type: "token", name: "Token", description: "", schema, defaults: {}, fields: [], classNames: [], render: () => null, perVisitor: true, load: async (_, c) => c.now.toISOString() }),
  ]);
  const page = { components: ["shared", "fan-only", "token"].map((type) => ({ type, props: {}, id: null })) } as never;
  const context = { db, artistId: "a", siteId: "s", basePath: "/", pageNumber: 1, query: new URLSearchParams(), now, detail: null, detailPatterns: {}, fan: null };

  it("says which Components depend on the visitor: those that read the signed-in Fan, and those marked so", async () => {
    const visitorSlots = new Set<number>();
    expect(await loadPageData(page, context, registry, { visitorSlots })).toEqual(["for everyone on /", "visitor", now.toISOString()]);
    expect([...visitorSlots]).toEqual([1, 2]);
  });

  it("loads only the Components asked for, leaving the rest as they were", async () => {
    const fan = { id: "f", email: "fan@x.test", memberNumber: 1, joinedAt: now };
    expect(await loadPageData(page, { ...context, fan }, registry, { only: new Set([1]) })).toEqual([undefined, "member", undefined]);
  });
});

describe("keying a cached page by its query string (#152)", () => {
  it("uses only the parameters its Components read, so tracking parameters share one entry", () => {
    const query = new WatchedQuery("year=1979&utm_source=mail");
    query.get("year");
    query.get("venue");
    expect(query.read).toEqual(new Set(["year", "venue"]));
    const read = [...(query.read as Set<string>)].sort();
    expect(queryKey("year=1979&utm_source=mail", read)).toBe(queryKey("utm_source=other&year=1979", read));
    expect(queryKey("year=1980", read)).not.toBe(queryKey("year=1979", read));
  });

  it("uses the whole query string once a Component reads all of it, such as a form keeping it for its return address", () => {
    const query = new WatchedQuery("mailing=done&utm_source=mail");
    expect(new URLSearchParams(query).get("utm_source")).toBe("mail");
    expect(query.read).toBe("all");
    expect(queryKey("a=1", "all")).not.toBe(queryKey("a=2", "all"));
  });
});
