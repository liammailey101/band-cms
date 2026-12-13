import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPublishable, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { saveArtistProfile } from "../content/artist-profile";
import { createGig, publishGig, type GigDraftInput } from "../content/gigs";
import { createNewsPost, publishNewsPost } from "../content/news";
import { createRelease, publishRelease, type ReleaseDraftInput } from "../content/releases";
import { createDetailLayout, createPage, openSiteFrame, publishPage, updatePageSettings } from "../page-builder/page-builder";
import { ensureLinkInBioPage } from "./link-in-bio";
import { eq } from "drizzle-orm";
import { setSitePlan, whatStopsOnStandard } from "../billing/plan";
import { artists, pages } from "../db/schema";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  return { owner, artist, site };
}

const releaseForm = (input: Partial<ReleaseDraftInput>): ReleaseDraftInput => ({
  title: "Release",
  slug: "",
  type: "album",
  releaseDate: "1979-05-13",
  label: "",
  artwork: "",
  tracks: [],
  streamingLinks: {},
  buyLinks: "",
  smartLink: "",
  preSaveLink: "",
  story: "",
  credits: "",
  personnel: "",
  ...input,
});

const gigForm = (input: Partial<GigDraftInput>): GigDraftInput => ({
  slug: "",
  date: "2027-01-01",
  time: "",
  venue: "Venue",
  city: "Belfast",
  country: "UK",
  ticketUrl: "",
  status: "on-sale",
  supportActs: "",
  setList: "",
  galleryUrl: "",
  ...input,
});

async function visit(site: { id: string; artistId: string }, address: string) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns, taggedDetailPatterns };
  return renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} />);
}

describe("the Link-in-bio page", () => {
  it("is made once, live at /links without the Site frame, from a Link list that keeps itself up to date", async () => {
    const { owner, artist, site } = await givenSite();
    await publishPage(db, owner, (await openSiteFrame(db, owner, site.id)).id);
    for (const type of ["gig", "news"] as const) await publishPage(db, owner, (await createDetailLayout(db, owner, site.id, type)).id);
    await saveArtistProfile(db, owner, artist.id, {
      shortBio: "",
      longBio: "",
      genre: "",
      logo: "",
      heroImages: [],
      socialLinks: "https://www.instagram.com/theundertones",
      supporterLinks: "",
      pressPhotos: [],
      techRider: "",
      bookingName: "",
      bookingEmail: "",
      bookingPhone: "",
    });
    const release = await createRelease(db, owner, artist.id, releaseForm({ title: "Dig Yourself Deep", releaseDate: "2026-11-01", smartLink: "https://smart.example/dig" }));
    await givenPublishable(db, "release", artist.id, release.id);
    await publishRelease(db, owner, artist.id, release.id);
    const withTickets = await createGig(db, owner, artist.id, gigForm({ date: "2027-02-01", venue: "Olympia", city: "Dublin", ticketUrl: "https://t.example/o" }));
    await publishGig(db, owner, artist.id, withTickets.id);
    const noTickets = await createGig(db, owner, artist.id, gigForm({ date: "2027-01-20", venue: "Ulster Hall", status: "tickets-soon" }));
    await publishGig(db, owner, artist.id, noTickets.id);
    const cancelled = await createGig(db, owner, artist.id, gigForm({ date: "2027-01-10", venue: "Gone Hall", status: "cancelled" }));
    await publishGig(db, owner, artist.id, cancelled.id);
    const post = await createNewsPost(db, owner, artist.id, { title: "Back on the road" });
    await givenPublishable(db, "news", artist.id, post.id);
    await publishNewsPost(db, owner, artist.id, post.id, { now: new Date("2026-12-01T12:00:00Z") });

    const pageId = await db.transaction((tx) => ensureLinkInBioPage(tx, site.id));
    expect(pageId).not.toBeNull();
    const html = await visit(site, "/links");
    expect(html).not.toContain("c-header");
    expect(html).toContain('<h1 class="c-link-list__heading">The Undertones</h1>');
    const links = [...html.matchAll(/<a class="c-link-list__link" href="([^"]+)"(?: ping="[^"]+")?><span class="c-link-list__label">([^<]+)<\/span><span class="c-link-list__detail">([^<]+)</g)].map((m) => [m[1], m[2], m[3]]);
    expect(links).toEqual([
      ["https://smart.example/dig", "Dig Yourself Deep", "Listen now"],
      ["/gigs/2027-01-20-ulster-hall", "Ulster Hall, Belfast", "Wednesday 20 January 2027"],
      ["https://t.example/o", "Olympia, Dublin", "Monday 1 February 2027, tickets"],
      [expect.stringMatching(/^\/news\/.*back-on-the-road$/), "Back on the road", "News"],
    ]);
    expect(html).toContain('href="https://www.instagram.com/theundertones"');
    // Ticket and Listen links count their clicks for Site analytics (#190).
    expect(html).toContain('href="https://smart.example/dig" ping="/_count/listen-click"');
    expect(html).toContain('href="https://t.example/o" ping="/_count/ticket-click"');

    // Never made twice, nor over a Page a Designer has put at /links.
    expect(await db.transaction((tx) => ensureLinkInBioPage(tx, site.id))).toBeNull();
  });

  it("is not made where a Page already uses /links, even only in its Draft", async () => {
    const { owner, site } = await givenSite();
    const page = await createPage(db, owner, site.id, { title: "Elsewhere", slug: "elsewhere" });
    await updatePageSettings(db, owner, page.id, { title: "Elsewhere", slug: "links", seoTitle: "", seoDescription: "" });
    expect(await db.transaction((tx) => ensureLinkInBioPage(tx, site.id))).toBeNull();
  });

  it("is made when a Site is put on Plus, and stays an ordinary Page back on Standard", async () => {
    const { artist, site } = await givenSite();
    const workspaceId = (await db.select({ workspaceId: artists.workspaceId }).from(artists).where(eq(artists.id, artist.id)))[0].workspaceId;
    await setSitePlan(db, workspaceId, site.id, "plus", null);
    // Nothing of the Link-in-bio page stops (other Plus features, such as Site analytics, may be listed).
    expect((await whatStopsOnStandard(db, site.id)).map((entry) => entry.feature)).not.toContain("Link-in-bio page");
    await setSitePlan(db, workspaceId, site.id, "standard", null);
    await setSitePlan(db, workspaceId, site.id, "plus", null);
    const made = await db.select({ path: pages.path, hideFrame: pages.hideFrame, live: pages.publishedAt }).from(pages).where(eq(pages.siteId, site.id));
    expect(made.filter((page) => page.path === "/links")).toEqual([{ path: "/links", hideFrame: true, live: expect.any(Date) }]);
    expect(await visit(site, "/links")).toContain("c-link-list");
  });
});
