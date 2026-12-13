import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createArtist, createSite, findArtist, listArtistsWithSites } from "../admin/artists";
import { WorkspaceError } from "../admin/workspace-error";
import { artistRoles, pages, sites } from "../db/schema";
import { itemAddressOnSite } from "./item-address";
import { mainSiteOf, setMainSite } from "./main-site";

const db = useTestDb({ beforeEach, afterAll });
const ORIGIN = "https://admin.bandcms.localhost";

async function artistWithSites(...subdomains: string[]) {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: `owner@${workspace.slug}.test`, isOwner: true });
  const artist = await createArtist(db, workspace.id, { name: "The Undertones" });
  const created = [];
  for (const subdomain of subdomains) created.push(await createSite(db, workspace.id, artist.id, { name: subdomain, subdomain }));
  return { workspace, owner, artist, sites: created };
}

describe("An Artist's Main Site", () => {
  it("is its first Site, and stays so as more are added", async () => {
    const { artist, sites: [first] } = await artistWithSites("undertones", "undertones-tour");

    expect((await mainSiteOf(db, artist.id))?.id).toBe(first.id);
  });

  it("is none while the Artist has no Sites", async () => {
    const { artist } = await artistWithSites();

    expect(await mainSiteOf(db, artist.id)).toBeNull();
  });

  it("can be changed by an owner or a Designer, and is marked on the Artist's Sites", async () => {
    const { workspace, owner, artist, sites: [first, tour] } = await artistWithSites("undertones", "undertones-tour");
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@mm.test" });
    await db.insert(artistRoles).values({ staffId: designer.id, artistId: artist.id, role: "designer" });

    await setMainSite(db, designer, tour.id);
    expect((await mainSiteOf(db, artist.id))?.id).toBe(tour.id);
    const listed = (await listArtistsWithSites(db, workspace.id)).items[0].sites;
    expect(listed.map((s) => [s.subdomain, s.isMain])).toEqual([
      ["undertones", false],
      ["undertones-tour", true],
    ]);

    await setMainSite(db, owner, first.id);
    expect((await findArtist(db, workspace.id, artist.id))?.sites.find((s) => s.isMain)?.id).toBe(first.id);
  });

  it("cannot be changed by an Editor, or from another Workspace", async () => {
    const { workspace, artist, sites: [first, tour] } = await artistWithSites("undertones", "undertones-tour");
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@mm.test" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: artist.id, role: "editor" });
    const other = await givenWorkspace(db);
    const stranger = await givenStaff(db, { workspaceId: other.id, email: "owner@other.test", isOwner: true });

    await expect(setMainSite(db, editor, tour.id)).rejects.toThrow(WorkspaceError);
    await expect(setMainSite(db, stranger, tour.id)).rejects.toThrow(WorkspaceError);
    expect((await mainSiteOf(db, artist.id))?.id).toBe(first.id);
  });

  it("moves to the Artist's oldest other Site when the Main Site is deleted, and to none when the last goes", async () => {
    const { owner, artist, sites: [first, tour, shop] } = await artistWithSites("undertones", "undertones-tour", "undertones-shop");
    await setMainSite(db, owner, shop.id);

    await db.delete(sites).where(eq(sites.id, shop.id));
    expect((await mainSiteOf(db, artist.id))?.id).toBe(first.id);

    await db.delete(sites).where(eq(sites.id, first.id));
    expect((await mainSiteOf(db, artist.id))?.id).toBe(tour.id);

    await db.delete(sites).where(eq(sites.id, tour.id));
    expect(await mainSiteOf(db, artist.id)).toBeNull();
  });
});

describe("An item's public address on a Site", () => {
  async function siteWithLayouts() {
    const { sites: [site] } = await artistWithSites("undertones");
    const live = new Date();
    await db.insert(pages).values([
      { siteId: site.id, path: "/news/{year}/{slug}", title: "News post", detailOf: "news", publishedAt: live },
      { siteId: site.id, path: "/tour-dates/reviews/{slug}", title: "Live review", detailOf: "news", detailTag: "live review", publishedAt: live },
      { siteId: site.id, path: "/songs/{slug}", title: "Song", detailOf: "song", publishedAt: live },
      { siteId: site.id, path: "/gigs/{slug}", title: "Gig", detailOf: "gig", publishedAt: null },
      { siteId: site.id, path: "/releases/{year}/{month}/{slug}", title: "Release", detailOf: "release", publishedAt: live },
    ]);
    return site;
  }

  it("follows the Site's Detail layout for the item, including one chosen by a tag", async () => {
    const site = await siteWithLayouts();
    const date = new Date("2026-06-01T12:00:00Z");

    expect(await itemAddressOnSite(db, site, { contentType: "news", slug: "new-album", date, tags: ["album"] }, ORIGIN)).toBe(
      "https://undertones.bandcms.localhost/news/2026/new-album",
    );
    expect(await itemAddressOnSite(db, site, { contentType: "news", slug: "derry", date, tags: ["live review"] }, ORIGIN)).toBe(
      "https://undertones.bandcms.localhost/tour-dates/reviews/derry",
    );
    expect(await itemAddressOnSite(db, site, { contentType: "song", slug: "teenage-kicks" }, ORIGIN)).toBe(
      "https://undertones.bandcms.localhost/songs/teenage-kicks",
    );
  });

  it("dates a day by its own year and month", async () => {
    const site = await siteWithLayouts();

    expect(await itemAddressOnSite(db, site, { contentType: "release", slug: "hypnotised", date: "1980-04-01" }, ORIGIN)).toBe(
      "https://undertones.bandcms.localhost/releases/1980/04/hypnotised",
    );
  });

  it("is none when the Site has no live Detail layout for the item", async () => {
    const site = await siteWithLayouts();

    expect(await itemAddressOnSite(db, site, { contentType: "gig", slug: "derry-1979", date: new Date() }, ORIGIN)).toBeNull();
    expect(await itemAddressOnSite(db, site, { contentType: "photo-gallery", slug: "derry", date: new Date() }, ORIGIN)).toBeNull();
  });
});
