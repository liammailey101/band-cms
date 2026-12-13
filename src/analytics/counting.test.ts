import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { analyticsActions, analyticsDays, analyticsPages, analyticsReferrers, analyticsSalts, analyticsSocialVisits, analyticsVisitors, socialPosts } from "../db/schema";
import { isPersonViewing, recordAction, recordClick, recordPageView, referrerSource, dropKeptSalt, sweepAnalytics, visitorHash, type PageView } from "./counting";

const db = useTestDb({ beforeEach, afterAll });
// Salts belong to no Workspace, so emptying the database leaves them: start each test without.
beforeEach(async () => {
  await db.delete(analyticsSalts);
  dropKeptSalt();
});

const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
const headers = (entries: Record<string, string>) => new Headers(entries);

describe("who is counted", () => {
  it("counts a person's browser opening a page", () => {
    expect(isPersonViewing(headers({ "user-agent": FIREFOX }))).toBe(true);
  });

  it.each([
    ["Googlebot", "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"],
    ["Bingbot", "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)"],
    ["Facebook's link preview", "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"],
    ["a headless browser", "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36"],
    ["Lighthouse", "Mozilla/5.0 (Linux; Android 11) AppleWebKit/537.36 Chrome-Lighthouse"],
    ["curl", "curl/8.5.0"],
    ["a script", "python-requests/2.32"],
    ["no browser at all", ""],
  ])("leaves out %s", (_, agent) => {
    expect(isPersonViewing(headers({ "user-agent": agent }))).toBe(false);
  });

  it.each([
    ["Sec-Purpose", { "sec-purpose": "prefetch;prerender" }],
    ["Purpose", { purpose: "prefetch" }],
    ["Firefox's X-Moz", { "x-moz": "prefetch" }],
    ["Next.js", { "next-router-prefetch": "1" }],
  ])("leaves out prefetches (%s)", (_, extra) => {
    expect(isPersonViewing(headers({ "user-agent": FIREFOX, ...extra }))).toBe(false);
  });

});

describe("where a view came from", () => {
  it("names the other website by host", () => {
    expect(referrerSource("https://www.instagram.com/theundertones/?x=1", "undertones.example.com")).toBe("instagram.com");
    expect(referrerSource("https://l.facebook.com/l.php?u=abc", "undertones.example.com")).toBe("l.facebook.com");
  });

  it("is nothing for the Site's own pages, no referrer or a non-web one", () => {
    expect(referrerSource("https://undertones.example.com/news", "undertones.example.com")).toBeNull();
    expect(referrerSource("http://undertones.bandcms.localhost:3000/", "undertones.bandcms.localhost:3000")).toBeNull();
    expect(referrerSource(null, "undertones.example.com")).toBeNull();
    expect(referrerSource("android-app://com.google.android.gm/", "undertones.example.com")).toBeNull();
    expect(referrerSource("not a url", "undertones.example.com")).toBeNull();
  });
});

describe("visitor hashes", () => {
  const view = { siteId: "site-1", ip: "203.0.113.9", userAgent: FIREFOX };

  it("are the same for one visitor on one Site under one day's salt", () => {
    expect(visitorHash("salt-a", view)).toBe(visitorHash("salt-a", { ...view }));
  });

  it("differ on another day (salt), another Site, another address or browser", () => {
    const hash = visitorHash("salt-a", view);
    expect(visitorHash("salt-b", view)).not.toBe(hash);
    expect(visitorHash("salt-a", { ...view, siteId: "site-2" })).not.toBe(hash);
    expect(visitorHash("salt-a", { ...view, ip: "203.0.113.10" })).not.toBe(hash);
    expect(visitorHash("salt-a", { ...view, userAgent: `${FIREFOX} x` })).not.toBe(hash);
  });

  it("don't contain the IP address", () => {
    expect(visitorHash("salt-a", view)).not.toContain("203.0.113.9");
  });
});

describe("recordPageView", () => {
  const morning = new Date("2026-12-10T09:00:00Z");
  const evening = new Date("2026-12-10T21:00:00Z");
  const nextDay = new Date("2026-12-11T09:00:00Z");

  async function aSite() {
    const site = await givenSite(db, { subdomain: "undertones" });
    const view = (extra: Partial<PageView> = {}): PageView => ({
      siteId: site.id,
      path: "/",
      ip: "203.0.113.9",
      userAgent: FIREFOX,
      referrer: null,
      host: "undertones.example.com",
      ...extra,
    });
    return { site, view };
  }

  it("adds up a day's page views and visitors, each visitor once", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), morning);
    await recordPageView(db, view({ path: "/news" }), evening);
    await recordPageView(db, view({ ip: "198.51.100.1" }), evening);

    expect(await db.select().from(analyticsDays)).toEqual([expect.objectContaining({ day: "2026-12-10", pageViews: 3, visitors: 2 })]);
  });

  it("keeps views per address and per other website", async () => {
    const { view } = await aSite();
    await recordPageView(db, view({ referrer: "https://www.instagram.com/" }), morning);
    await recordPageView(db, view({ path: "/news", referrer: "https://undertones.example.com/" }), morning);
    await recordPageView(db, view({ referrer: "https://instagram.com/p/1" }), morning);

    const pages = await db.select({ path: analyticsPages.path, views: analyticsPages.views }).from(analyticsPages);
    expect(pages.sort((a, b) => a.path.localeCompare(b.path))).toEqual([
      { path: "/", views: 2 },
      { path: "/news", views: 1 },
    ]);
    expect(await db.select({ source: analyticsReferrers.source, views: analyticsReferrers.views }).from(analyticsReferrers)).toEqual([{ source: "instagram.com", views: 2 }]);
  });

  it("counts a returning visitor again on a new day, under a new salt", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), morning);
    const [first] = await db.select().from(analyticsSalts);
    await recordPageView(db, view(), nextDay);
    const [second] = await db.select().from(analyticsSalts);

    expect(second.salt).not.toBe(first.salt);
    const days = await db.select({ day: analyticsDays.day, visitors: analyticsDays.visitors }).from(analyticsDays);
    expect(days.sort((a, b) => a.day.localeCompare(b.day))).toEqual([
      { day: "2026-12-10", visitors: 1 },
      { day: "2026-12-11", visitors: 1 },
    ]);
  });

  it("forgets the day's salt and visitor hashes once the day is over, keeping its totals", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), morning);
    await recordPageView(db, view(), nextDay);

    expect((await db.select({ day: analyticsSalts.day }).from(analyticsSalts)).map((s) => s.day)).toEqual(["2026-12-11"]);
    expect((await db.select({ day: analyticsVisitors.day }).from(analyticsVisitors)).map((v) => v.day)).toEqual(["2026-12-11"]);
    expect(await db.select().from(analyticsDays)).toHaveLength(2);
  });

  it("doesn't count a view from a day that is over, after the next day's salt was made", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), morning);
    await recordPageView(db, view(), nextDay);
    dropKeptSalt(); // another server, still finishing yesterday's view
    await recordPageView(db, view({ ip: "198.51.100.1" }), evening);

    const days = await db.select({ day: analyticsDays.day, visitors: analyticsDays.visitors }).from(analyticsDays);
    expect(days.sort((a, b) => a.day.localeCompare(b.day))).toEqual([
      { day: "2026-12-10", visitors: 1 },
      { day: "2026-12-11", visitors: 1 },
    ]);
    expect((await db.select({ day: analyticsSalts.day }).from(analyticsSalts)).map((s) => s.day)).toEqual(["2026-12-11"]);
  });

  it("forgets yesterday's hashes in the daily sweep, even when no one visits today", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), morning);
    await sweepAnalytics(db, nextDay);
    expect(await db.select().from(analyticsSalts)).toEqual([]);
    expect(await db.select().from(analyticsVisitors)).toEqual([]);
    expect(await db.select().from(analyticsDays)).toHaveLength(1);
  });

  it("uses UK days: just after midnight in summer is the next day", async () => {
    const { view } = await aSite();
    await recordPageView(db, view(), new Date("2026-07-01T23:30:00Z"));
    expect((await db.select({ day: analyticsDays.day }).from(analyticsDays))[0].day).toBe("2026-07-02");
  });
});

describe("actions and Social post visits (#190)", () => {
  const now = new Date("2026-12-10T09:00:00Z");

  it("adds up each action per Site and UK day", async () => {
    const site = await givenSite(db, { subdomain: "undertones" });
    await recordAction(db, site.id, "ticket-click", now);
    await recordAction(db, site.id, "ticket-click", now);
    await recordAction(db, site.id, "enquiry", new Date("2026-12-11T09:00:00Z"));
    const rows = await db.select({ day: analyticsActions.day, action: analyticsActions.action, count: analyticsActions.count }).from(analyticsActions);
    expect(rows.sort((a, b) => a.day.localeCompare(b.day))).toEqual([
      { day: "2026-12-10", action: "ticket-click", count: 2 },
      { day: "2026-12-11", action: "enquiry", count: 1 },
    ]);
  });

  it("counts a visit from a Social post's link per post and network, only for the Site's own Artist's posts", async () => {
    const site = await givenSite(db, { subdomain: "undertones" });
    const other = await givenSite(db, { subdomain: "other" });
    const post = async (artistId: string) =>
      (await db.insert(socialPosts).values({ artistId, contentType: "news", itemId: site.id, itemTitle: "Hello", sendAt: now }).returning())[0].id;
    const ours = await post(site.artistId);
    const theirs = await post(other.artistId);
    const view = (social: PageView["social"], ip = "203.0.113.9") => recordPageView(db, { siteId: site.id, path: "/news/hello", ip, userAgent: FIREFOX, referrer: null, host: "undertones.example.com", social }, now);
    await view({ network: "facebook", postId: ours });
    await view({ network: "facebook", postId: ours }, "198.51.100.1");
    await view({ network: "tiktok", postId: ours });
    await view({ network: "facebook", postId: theirs });

    const visits = await db.select({ postId: analyticsSocialVisits.postId, network: analyticsSocialVisits.network, visits: analyticsSocialVisits.visits }).from(analyticsSocialVisits);
    expect(visits.sort((a, b) => a.network.localeCompare(b.network))).toEqual([
      { postId: ours, network: "facebook", visits: 2 },
      { postId: ours, network: "tiktok", visits: 1 },
    ]);
    // Each is still a page view too.
    expect((await db.select().from(analyticsDays))[0].pageViews).toBe(4);
  });

  it("counts a ticket or Listen click once a day per visitor and link", async () => {
    const site = await givenSite(db, { subdomain: "undertones" });
    const click = (ip: string, target: string) => ({ siteId: site.id, ip, userAgent: FIREFOX, target });
    await recordClick(db, click("203.0.113.9", "https://tickets.example/a"), "ticket-click", now);
    await recordClick(db, click("203.0.113.9", "https://tickets.example/a"), "ticket-click", now);
    await recordClick(db, click("203.0.113.9", "https://tickets.example/b"), "ticket-click", now);
    await recordClick(db, click("198.51.100.1", "https://tickets.example/a"), "ticket-click", now);
    await recordClick(db, click("203.0.113.9", "https://tickets.example/a"), "ticket-click", new Date("2026-12-11T09:00:00Z"));
    const rows = await db.select({ day: analyticsActions.day, count: analyticsActions.count }).from(analyticsActions);
    expect(rows.sort((a, b) => a.day.localeCompare(b.day))).toEqual([
      { day: "2026-12-10", count: 3 },
      { day: "2026-12-11", count: 1 },
    ]);
  });

  it("counts a visitor reloading a page from a Social post's link once for the post, though each is a page view", async () => {
    const site = await givenSite(db, { subdomain: "undertones" });
    const [post] = await db.insert(socialPosts).values({ artistId: site.artistId, contentType: "news", itemId: site.id, itemTitle: "Hello", sendAt: now }).returning();
    const view = () => recordPageView(db, { siteId: site.id, path: "/", ip: "203.0.113.9", userAgent: FIREFOX, referrer: null, host: "x", social: { network: "facebook", postId: post.id } }, now);
    await view();
    await view();
    expect((await db.select().from(analyticsSocialVisits))[0].visits).toBe(1);
    expect((await db.select().from(analyticsDays))[0]).toMatchObject({ pageViews: 2, visitors: 1 });
  });
});
