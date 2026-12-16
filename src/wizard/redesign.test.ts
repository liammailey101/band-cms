import { randomUUID } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { and, desc, eq, isNotNull } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPublishable, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import type { PageChecker } from "../ai/page-checks";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { createNewsPost, publishNewsPost, saveNewsDraft } from "../content/news";
import { createRelease, publishRelease } from "../content/releases";
import { createSong, publishSong } from "../content/songs";
import { designSessions, pages, sites, siteWizards, themeVersions } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { publishPage, updatePageSettings } from "../page-builder/page-builder";
import { resolveSitePath } from "../sites/resolve-path";
import { loadSiteTheme, publishTheme, restoreThemeVersion } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { buildUndertonesSite } from "../undertones/build-site";
import { UNDERTONES_CSS, UNDERTONES_TOKENS } from "../undertones/site-design";
import { buildRedesign, featuresOfSite, redesignDraftsInTheWay, pageKindOf, sitePagesByKind, startRedesign } from "./redesign";
import { confirmWizardAnswers, saveWizardArtist, saveWizardFeatures, saveWizardPurpose, wizardFor } from "./site-wizards";
import { buildWizardDirection } from "./wizard-build";
import { askWizardDirections, wizardDirectionsFor } from "./wizard-directions";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-16T12:00:00Z");
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-redesign-")));
});

const passing: PageChecker = { check: async () => ({ ok: true, failures: [] }) };
// At the real time: building marks the Site unchecked at the real time, and an older check never replaces a newer one.
const check = { checker: passing, siteOrigin: () => "http://undertones.bandcms.test" };

/** A copy of the Undertones Site as build:undertones makes it, with an item of each kind that has a Detail layout. */
async function givenUndertones() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "The Undertones", subdomain: "undertones" })), artistId: artist.id };
  await buildUndertonesSite(db, owner, site.id, { storage });

  const news = async (title: string, tags = "") => {
    const post = await createNewsPost(db, owner, artist.id, { title });
    if (tags) await saveNewsDraft(db, owner, artist.id, post.id, { title, slug: "", summary: "", body: "Words.", coverImage: "", tags, author: "" });
    await givenPublishable(db, "news", artist.id, post.id);
    await publishNewsPost(db, owner, artist.id, post.id, { goLiveAt: new Date("2026-11-01T12:00:00Z"), now });
  };
  await news("New album out now");
  await news("Live at the Ulster Hall", "live review");
  await news("Club night", "club");
  const release = await createRelease(db, owner, artist.id, {
    title: "Hypnotised", slug: "", type: "album", releaseDate: "1980-04-01", label: "Sire", artwork: "", tracks: [], streamingLinks: {},
    buyLinks: "", smartLink: "", preSaveLink: "", story: "", credits: "", personnel: "",
  });
  await givenPublishable(db, "release", artist.id, release.id);
  await publishRelease(db, owner, artist.id, release.id);
  const song = await createSong(db, owner, artist.id, { title: "Teenage Kicks", slug: "", writers: "O'Neill", notes: "", lyrics: "" });
  await publishSong(db, owner, artist.id, song.id);
  return { owner, designer, artist, site };
}

/** What each address shows: the live Page's address and whether it is an item, or where it redirects, or nothing. */
async function whatIsAt(site: { id: string; artistId: string }, address: string) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved) return "nothing";
  if ("redirect" in resolved) return `redirect ${resolved.redirect}`;
  return resolved.detail ? `item ${resolved.detail.type}` : `page ${resolved.page.title}`;
}

/** Every address the Undertones Site answers at: its Pages, an item through each Detail layout, and old addresses its Redirects send on. */
const ADDRESSES = [
  "/", "/news", "/tour-dates", "/music", "/music/songs", "/photos", "/videos", "/rocking-humdingers-club", "/rocking-humdingers-club/join",
  "/rocking-humdingers-club/account", "/contact", "/press-kit", "/search", "/terms", "/privacy",
  "/news/new-album-out-now", "/tour-dates/reviews/live-at-the-ulster-hall", "/rocking-humdingers-club/club-night", "/music/hypnotised", "/music/songs/teenage-kicks",
  "/articles/new-album-out-now", "/tour-dates/some-old-gig", "/news?page=2", "/no-such-page",
];

async function redesignWithDirections(actor: Awaited<ReturnType<typeof givenUndertones>>["owner"], siteId: string) {
  const wizardId = await startRedesign(db, actor, siteId);
  await saveWizardPurpose(db, actor, wizardId, "archive");
  await confirmWizardAnswers(db, actor, wizardId);
  await askWizardDirections(db, actor, wizardId, standInDesignModel(), storage);
  const { directions } = await wizardDirectionsFor(db, actor, wizardId);
  return { wizardId, direction: directions[0] };
}

describe("redesigning an existing Site with the New Site wizard (#301)", { timeout: 60_000 }, () => {
  it("starts from the Site's Look screen with its Artist and the features its Pages show ticked, carrying on an open redesign", async () => {
    const { owner, designer, artist, site } = await givenUndertones();
    const wizardId = await startRedesign(db, designer, site.id);
    const view = await wizardFor(db, designer, wizardId);
    expect(view).toMatchObject({ artistId: artist.id, siteId: site.id, siteName: "The Undertones", featuresChosen: true });
    expect(view.features).toEqual(["news", "gigs", "releases", "songs", "photos", "videos", "press-kit", "fan-club", "contact", "search"]);
    expect(await startRedesign(db, designer, site.id)).toBe(wizardId);
    // Only the kind of music changes: a redesign is for its Site's Artist, and isn't built as a new Site.
    await saveWizardArtist(db, designer, wizardId, { artistId: artist.id, genre: "Punk" });
    expect((await wizardFor(db, designer, wizardId)).genre).toBe("Punk");
    await expect(saveWizardArtist(db, owner, wizardId, { newArtistName: "Someone else" })).rejects.toMatchObject({ code: "redesign-artist-fixed" });
    await expect(buildWizardDirection(db, owner, wizardId, randomUUID(), { name: "x", subdomain: "x" }, { storage, gateway: null })).rejects.toMatchObject({ code: "wizard-not-found" });
  });

  it("lets one person at a time redesign a Site", async () => {
    const { owner, designer, site } = await givenUndertones();
    const other = await givenStaff(db, { workspaceId: owner.workspaceId, email: "other@x.test" });
    await setStaffRoles(db, owner.workspaceId, other.id, { [site.artistId]: "designer" });
    const wizardId = await startRedesign(db, designer, site.id);
    await expect(startRedesign(db, other, site.id)).rejects.toMatchObject({ code: "redesign-open-elsewhere" });
    // An owner carries on anyone's.
    expect(await startRedesign(db, owner, site.id)).toBe(wizardId);
  });

  it("finds each kind of Page by its wireframe, address or Components, preferring the one in the menu", async () => {
    const { owner, site } = await givenUndertones();
    const wizardId = await startRedesign(db, owner, site.id);
    const [row] = await db.select().from(siteWizards).where(eq(siteWizards.id, wizardId));
    expect(row.siteId).toBe(site.id);
    const rows = await db.select().from(pages).where(eq(pages.siteId, site.id));
    const byPath = (p: string) => rows.find((r) => r.path === p && !r.isFrame && !r.detailOf)!;
    expect(pageKindOf({ ...byPath("/tour-dates"), draft: { components: [{ id: "a", type: "gig-archive", props: {} }] } })).toBe("gigs");
    expect(pageKindOf({ path: "/", wireframe: null, isFrame: false, detailOf: null, draft: { components: [] } })).toBe("home");
    expect(pageKindOf({ path: "/x", wireframe: "news-card-grid", isFrame: false, detailOf: null, draft: { components: [] } })).toBe("news");
    expect(featuresOfSite(new Map([["lineup", null], ["countdown", null]]))).toEqual(["about"]);
    const kinds = sitePagesByKind([
      { pageId: "1", path: "/club/news", title: "Club news", wireframe: null, isFrame: false, detailOf: null, draft: { path: "/club/news", title: "", seoTitle: null, seoDescription: null, components: [{ id: "a", type: "news-list", props: {} }] } },
      { pageId: "2", path: "/latest", title: "Latest", wireframe: null, isFrame: false, detailOf: null, draft: { path: "/latest", title: "", seoTitle: null, seoDescription: null, components: [{ id: "b", type: "news-list", props: {} }] } },
      { pageId: "3", path: "/_frame", title: "Site frame", wireframe: null, isFrame: true, detailOf: null, draft: { path: "/_frame", title: "", seoTitle: null, seoDescription: null, components: [{ id: "h", type: "header", props: { navigation: "News | /club/news" } }] } },
    ]);
    expect(kinds.get("news")?.path).toBe("/club/news");
  });

  it("puts the direction in the Drafts of the Site's own Pages, keeps every address, and changes nothing live until published; the old look can be restored", async () => {
    const { owner, site } = await givenUndertones();
    const before = Object.fromEntries(await Promise.all(ADDRESSES.map(async (a) => [a, await whatIsAt(site, a)] as const)));
    expect(before["/music/songs/teenage-kicks"]).toBe("item song");
    expect(before["/articles/new-album-out-now"]).toMatch(/^redirect /);
    const livePages = await db.select({ id: pages.id, path: pages.path, publishedAt: pages.publishedAt, detailOf: pages.detailOf }).from(pages).where(eq(pages.siteId, site.id));
    const [{ publishedThemeVersion: liveTheme }] = await db.select().from(sites).where(eq(sites.id, site.id));

    const { wizardId, direction } = await redesignWithDirections(owner, site.id);
    const built = await buildRedesign(db, owner, wizardId, direction.id, { replacing: null, storage, check });
    if (!("sessionId" in built)) throw new Error("not built");

    // Nothing live has changed: same Pages, same live Theme, same answers at every address.
    const after = await db.select().from(pages).where(eq(pages.siteId, site.id));
    for (const page of livePages) expect(after.find((p) => p.id === page.id)).toMatchObject({ path: page.path, publishedAt: page.publishedAt });
    expect(Object.fromEntries(await Promise.all(ADDRESSES.map(async (a) => [a, await whatIsAt(site, a)] as const)))).toEqual(before);
    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: UNDERTONES_TOKENS, customCss: UNDERTONES_CSS });
    const [now1] = await db.select().from(sites).where(eq(sites.id, site.id));
    expect(now1.publishedThemeVersion).toBe(liveTheme);

    // The Drafts: the Site's own addresses on the direction's wireframes, links pointed at them.
    const gigs = after.find((p) => p.path === "/tour-dates" && !p.detailOf)!;
    expect(gigs.wireframe).toBe(direction.pages.find((p) => p.kind === "gigs")!.wireframe);
    expect(gigs.draft?.path).toBe("/tour-dates");
    const home = after.find((p) => p.path === "/")!;
    const homeLinks = JSON.stringify(home.draft?.components);
    expect(homeLinks).not.toContain('"/gigs"');
    const newsLayout = after.find((p) => p.detailOf === "news" && p.detailTag === null)!;
    expect(newsLayout.draft?.path).toBe("/news/{slug}");
    const frame = after.find((p) => p.isFrame)!;
    const header = frame.draft!.components.find((c) => c.type === "header")!;
    expect(String(header.props.navigation)).toContain("/tour-dates");
    // The new look waits in an unpublished Theme version on the plain wireframe tokens, and needs its check.
    const [newest] = await db.select().from(themeVersions).where(eq(themeVersions.siteId, site.id)).orderBy(desc(themeVersions.number)).limit(1);
    expect(newest).toMatchObject({ number: built.themeVersion, customCss: direction.css, tokens: WIREFRAME_TOKENS });
    expect(await db.select().from(siteWizards)).toHaveLength(0);
    const [session] = await db.select().from(designSessions).where(and(eq(designSessions.siteId, site.id), isNotNull(designSessions.builtAt)));
    expect(session).toMatchObject({ id: built.sessionId, refinesSite: true });

    // Published: every address still answers as before (the look and layout are new).
    for (const page of await db.select().from(pages).where(and(eq(pages.siteId, site.id), isNotNull(pages.draft)))) {
      if (page.publishedAt) await publishPage(db, owner, page.id);
    }
    await publishTheme(db, owner, site.id, String(built.themeVersion));
    expect(Object.fromEntries(await Promise.all(ADDRESSES.map(async (a) => [a, await whatIsAt(site, a)] as const)))).toEqual(before);
    expect((await loadSiteTheme(db, site.id)).customCss).toBe(direction.css);

    // The old look is a version to restore.
    await restoreThemeVersion(db, owner, site.id, String(liveTheme));
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: UNDERTONES_TOKENS, customCss: UNDERTONES_CSS });
  });

  it("adds a Page for a kind the Site hasn't got, unpublished and in the menu's Draft, unless a Redirect already answers at its address", async () => {
    const { owner, site } = await givenUndertones();
    // The Undertones Redirects send /about to the home Page.
    const wizardId = await startRedesign(db, owner, site.id);
    await saveWizardFeatures(db, owner, wizardId, [...(await wizardFor(db, owner, wizardId)).features, "about"]);
    const { direction } = await redesignWithDirections(owner, site.id);
    await buildRedesign(db, owner, wizardId, direction.id, { replacing: null, storage });

    const after = await db.select().from(pages).where(eq(pages.siteId, site.id));
    expect(after.some((p) => p.path === "/about")).toBe(false);
    const lineup = after.find((p) => p.path === "/line-up")!;
    expect(lineup).toMatchObject({ publishedAt: null, wireframe: direction.pages.find((p) => p.kind === "lineup")!.wireframe });
    const header = after.find((p) => p.isFrame)!.draft!.components.find((c) => c.type === "header")!;
    expect(String(header.props.navigation)).toMatch(/Line-up \| \/line-up$/);
    expect(String(header.props.navigation)).not.toContain("/about");
    expect(await whatIsAt(site, "/about")).toBe("redirect /");
  });

  it("asks before replacing unpublished changes on the Site's Pages", async () => {
    const { owner, site } = await givenUndertones();
    const [news] = await db.select().from(pages).where(and(eq(pages.siteId, site.id), eq(pages.path, "/news")));
    await updatePageSettings(db, owner, news.id, { title: "Latest news", slug: "news", seoTitle: "", seoDescription: "" });
    const { wizardId, direction } = await redesignWithDirections(owner, site.id);
    expect(await redesignDraftsInTheWay(db, owner, wizardId, direction.id)).toEqual(["Latest news"]);
    expect(await buildRedesign(db, owner, wizardId, direction.id, { replacing: null, storage })).toEqual({ draftsInTheWay: ["Latest news"] });
    // Agreed to replace other Pages' changes than those there now: asked again.
    expect(await buildRedesign(db, owner, wizardId, direction.id, { replacing: ["News"], storage })).toEqual({ draftsInTheWay: ["Latest news"] });
    expect(await db.select().from(siteWizards)).toHaveLength(1);
    const built = await buildRedesign(db, owner, wizardId, direction.id, { replacing: ["Latest news"], storage });
    expect(built).toHaveProperty("sessionId");
    const [after] = await db.select().from(pages).where(eq(pages.id, news.id));
    // The Page keeps the title in its Draft; its Components are the direction's.
    expect(after.draft?.title).toBe("Latest news");
  });
});
