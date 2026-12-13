import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { pageNumberOutOfRange } from "../components/paging";
import { createGig, publishGig, type GigDraftInput } from "../content/gigs";
import { onThisDayDates, upcomingGigs } from "../content/gigs-public";
import { gigs } from "../db/schema";
import { addComponent, createDetailLayout, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  return { owner, artist, site };
}
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

const gigForm = (input: Partial<GigDraftInput>): GigDraftInput => ({
  slug: "",
  date: "2027-01-01",
  time: "",
  venue: "Venue",
  city: "Belfast",
  country: "UK",
  ticketUrl: "https://tickets.example.com",
  status: "on-sale",
  supportActs: "",
  setList: "",
  galleryUrl: "",
  ...input,
});

async function publishGigWith(owner: Owner, artistId: string, input: Partial<GigDraftInput>) {
  const gig = await createGig(db, owner, artistId, gigForm(input));
  await publishGig(db, owner, artistId, gig.id);
  return gig;
}

async function givenPageWith(owner: Owner, siteId: string, slug: string, type: string, settings: Record<string, string>) {
  const page = await createPage(db, owner, siteId, { title: slug, slug });
  await addComponent(db, owner, page.id, type);
  const [placed] = (await editablePage(db, owner, page.id)).draft.components;
  const form = new FormData();
  for (const [name, value] of Object.entries(settings)) form.set(name, value);
  await updateComponent(db, owner, page.id, placed.id, form);
  await publishPage(db, owner, page.id);
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return { status: 404 as const, html: "" };
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), basePath, pageNumber, detail, detailPatterns };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return { status: 404 as const, html: "" };
  return { status: 200 as const, title: resolved.page.title, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

describe("gigs on Sites", () => {
  it("lists upcoming Gigs soonest first with ticket buttons or status, and the next one in a banner", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishGigWith(owner, artist.id, { date: "2027-02-01", venue: "Olympia", city: "Dublin", ticketUrl: "https://t.example/o" });
    await publishGigWith(owner, artist.id, { date: "2026-12-10", venue: "Ulster Hall", status: "sold-out" });
    await publishGigWith(owner, artist.id, { date: "2026-12-09", venue: "Yesterday Hall" });
    await givenPageWith(owner, site.id, "gigs", "gig-upcoming", { heading: "Upcoming gigs", limit: "10", showSupport: "on" });
    await givenPageWith(owner, site.id, "next", "gig-next", { heading: "Next gig" });

    const { html } = await visit(site, "/gigs");
    expect(html.indexOf("Ulster Hall")).toBeLessThan(html.indexOf("Olympia"));
    expect(html).not.toContain("Yesterday Hall");
    expect(html).toContain("Sold out");
    expect(html).toContain('href="https://t.example/o" ping="/_count/ticket-click">Tickets<span class="bc-visually-hidden"> for Olympia, Dublin, Monday 1 February 2027</span>');
    expect((await visit(site, "/next")).html).toContain("Ulster Hall, Belfast");
  });

  it("pages an archive of 1,000+ Gigs newest first, filtered by year and venue at stable addresses", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const rows = Array.from({ length: 1200 }, (_, i) => {
      const date = new Date(Date.UTC(1978, 0, 1) + i * 8 * 86_400_000).toISOString().slice(0, 10);
      const venue = i % 3 === 0 ? "Ulster Hall" : `Club ${i}`;
      return { artistId: artist.id, slug: `gig-${i}`, date, venue, city: "Belfast", publishedAt: now };
    });
    await db.insert(gigs).values(rows);
    await givenPageWith(owner, site.id, "gigs/archive", "gig-archive", { heading: "", pageSize: "25", showFilters: "on" });

    const first = await visit(site, "/gigs/archive");
    expect(first.html).toContain("1,200 gigs, page 1 of 48");
    expect(first.html).toContain("Club 1199");
    const last = await visit(site, "/gigs/archive/page/48");
    expect(last.html).toContain("Ulster Hall");
    expect((await visit(site, "/gigs/archive/page/49")).status).toBe(404);

    const in1979 = await visit(site, "/gigs/archive?year=1979");
    const count = rows.filter((r) => r.date.startsWith("1979")).length;
    expect(in1979.html).toContain(`${count} gigs`);
    expect(in1979.html).toContain('<option value="1979" selected="">1979</option>');

    const ulster = await visit(site, "/gigs/archive/page/2?venue=ulster");
    expect(ulster.html).toContain("400 gigs, page 2 of 16");
    expect(ulster.html).not.toContain("Club ");
    expect(ulster.html).toContain('href="/gigs/archive/page/3?venue=ulster"');
  });

  it("pages the archive at ?page=N with page links jumping to it, as the old Undertones site did", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const rows = Array.from({ length: 60 }, (_, i) => ({ artistId: artist.id, slug: `gig-${i}`, date: `19${String(70 + Math.floor(i / 6)).padStart(2, "0")}-0${(i % 6) + 1}-10`, venue: `Club ${i}`, city: "Belfast", publishedAt: now }));
    await db.insert(gigs).values(rows);
    await givenPageWith(owner, site.id, "tour-dates", "gig-archive", { heading: "Past shows", pageSize: "20", showFilters: "on", pageParam: "page", anchor: "past-shows" });

    const second = await visit(site, "/tour-dates?page=2");
    expect(second.html).toContain("60 gigs, page 2 of 3");
    expect(second.html).toContain('<section class="c-gig-archive" id="past-shows">');
    expect(second.html).toContain('href="/tour-dates?page=3#past-shows" rel="next"');
    expect(second.html).toContain('action="/tour-dates#past-shows"');
    expect((await visit(site, "/tour-dates?year=1979&page=2")).status).toBe(404);
    expect((await visit(site, "/tour-dates?page=4")).status).toBe(404);
  });

  it("pages upcoming Gigs when set to, at ?page=N jumping to the list, with a link to every date, as the old home page did", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const rows = Array.from({ length: 45 }, (_, i) => ({ artistId: artist.id, slug: `soon-${i}`, date: `2027-${String(Math.floor(i / 28) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`, venue: `Hall ${i}`, city: "Derry", publishedAt: now }));
    await db.insert(gigs).values(rows);
    await givenPageWith(owner, site.id, "shows", "gig-upcoming", { heading: "Next shows", limit: "20", showSupport: "on", paged: "on", pageParam: "page", anchor: "next-shows", moreLink: "/tour-dates", moreLabel: "All tour dates" });

    const first = await visit(site, "/shows");
    expect(first.html).toContain('<section class="c-gig-upcoming" id="next-shows">');
    expect(first.html).toContain("Hall 0");
    expect(first.html).not.toContain("Hall 20<");
    expect(first.html).toContain('href="/shows?page=2#next-shows" rel="next"');
    expect(first.html).toContain('href="/tour-dates"');
    const third = await visit(site, "/shows?page=3");
    expect(third.html).toContain("Hall 44");
    expect(third.html).not.toContain("Hall 39<");
    expect((await visit(site, "/shows?page=4")).status).toBe(404);
  });

  it("shows every upcoming Gig up to its limit, unpaged, unless set to page", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const rows = Array.from({ length: 12 }, (_, i) => ({ artistId: artist.id, slug: `soon-${i}`, date: `2027-01-${String(i + 1).padStart(2, "0")}`, venue: `Hall ${i}`, city: "Derry", publishedAt: now }));
    await db.insert(gigs).values(rows);
    await givenPageWith(owner, site.id, "shows", "gig-upcoming", { heading: "Next shows", limit: "10", showSupport: "on" });

    const shown = await visit(site, "/shows");
    expect(shown.html).toContain("Hall 9<");
    expect(shown.html).not.toContain("Hall 10<");
    expect(shown.html).not.toContain("bc-pager");
    expect((await visit(site, "/shows/page/2")).status).toBe(404);
  });

  it("shows On this day: past Gigs on today's date in earlier years", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishGigWith(owner, artist.id, { date: "1979-12-10", venue: "Harp Bar" });
    await publishGigWith(owner, artist.id, { date: "1980-12-11", venue: "Not Today" });
    await givenPageWith(owner, site.id, "history", "gig-on-this-day", { heading: "On this day", limit: "5" });

    const { html } = await visit(site, "/history");
    expect(html).toContain("Monday 10 December 1979");
    expect(html).toContain("(47 years ago)");
    expect(html).not.toContain("Not Today");
  });

  it("lists upcoming Gigs one line each when set to, with the page count above, as the old Undertones home page did", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const rows = Array.from({ length: 25 }, (_, i) => ({ artistId: artist.id, slug: `soon-${i}`, date: `2027-01-${String(i + 2).padStart(2, "0")}`, venue: `Hall ${i}`, city: "Derry", country: "UK", publishedAt: now }));
    await db.insert(gigs).values(rows);
    await publishGigWith(owner, artist.id, { date: "2027-01-01", venue: "Ulster Hall", city: "Belfast", country: "UK", ticketUrl: "https://t.example/u" });
    await publishGigWith(owner, artist.id, { date: "2027-01-01", venue: "Vicar Street", city: "Dublin", country: "Ireland", status: "sold-out" });
    await givenPageWith(owner, site.id, "shows", "gig-upcoming", { heading: "Next shows", limit: "20", showSupport: "on", paged: "on", pageParam: "page", anchor: "next-shows", layout: "line", pagerAt: "above", showSummary: "on", noun: "shows", emptyText: "" });

    const { html } = await visit(site, "/shows");
    expect(html).toContain('<ul class="c-gig-upcoming__items c-gig-upcoming__items--line">');
    expect(html).toMatch(/<time dateTime="2027-01-01" class="c-gig-upcoming__date">1 Jan 2027<\/time><span class="c-gig-upcoming__dash" aria-hidden="true"> — <\/span><span class="c-gig-upcoming__where">Ulster Hall, Belfast, UK<\/span>/);
    expect(html).toContain('<a class="c-gig-upcoming__tickets" href="https://t.example/u" ping="/_count/ticket-click">Tickets');
    expect(html).toContain('<span class="c-gig-upcoming__where">Vicar Street, Dublin, Ireland</span><span class="c-gig-upcoming__status c-gig-upcoming__status--sold-out"> (sold out)</span>');
    expect(html).toContain('<p class="bc-pager__summary">Page 1 of 2 · 27 shows</p>');
    expect(html.indexOf("bc-pager")).toBeLessThan(html.indexOf("c-gig-upcoming__items"));
  });

  it("lists past Gigs one line each with the count and page links above, hidden when there are none, as the old tour dates page did", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await givenPageWith(owner, site.id, "tour-dates", "gig-archive", { heading: "Past shows", pageSize: "20", pageParam: "page", anchor: "past-shows", layout: "line", pagerAt: "above", showSummary: "on", noun: "shows", hideWhenEmpty: "on" });
    expect((await visit(site, "/tour-dates")).html).not.toContain("c-gig-archive");

    const rows = Array.from({ length: 25 }, (_, i) => ({ artistId: artist.id, slug: `past-${i}`, date: `1979-0${Math.floor(i / 9) + 1}-${String((i % 9) + 1).padStart(2, "0")}`, venue: `Club ${i}`, city: "Derry", country: "UK", publishedAt: now }));
    await db.insert(gigs).values(rows);
    const { html } = await visit(site, "/tour-dates?page=2");
    expect(html).toMatch(/<h2 class="c-gig-archive__heading">Past shows<\/h2><nav class="bc-pager" aria-label="Past shows: pages"><p class="bc-pager__summary">Page 2 of 2 · 25 shows<\/p>/);
    expect(html).toContain('<ul class="c-gig-archive__items c-gig-archive__items--line">');
    expect(html).toContain('<span class="c-gig-archive__where">Club 0, Derry, UK</span>');
    expect(html).not.toContain("c-gig-archive__count");
    expect(html).not.toContain("c-gig-archive__tickets");
  });

  it("says what the Designer chose when no Gigs are announced", async () => {
    const { owner, site } = await givenArtistSite();
    await givenPageWith(owner, site.id, "shows", "gig-upcoming", { heading: "Next shows", limit: "20", emptyText: "No upcoming shows at the moment — check back soon." });
    expect((await visit(site, "/shows")).html).toContain('<p class="c-gig-upcoming__empty">No upcoming shows at the moment — check back soon.</p>');
  });

  it("shows On this day by year when set to, naming the Artist, as the old Undertones home page did", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishGigWith(owner, artist.id, { date: "1979-12-10", venue: "Harp Bar", city: "Belfast" });
    await publishGigWith(owner, artist.id, { date: "2025-12-10", venue: "Ulster Hall", city: "Belfast" });
    await givenPageWith(owner, site.id, "history", "gig-on-this-day", { heading: "On this day", limit: "20", layout: "years" });

    const { html } = await visit(site, "/history");
    expect(html).toContain('<span class="c-gig-on-this-day__year">1979</span> <span class="c-gig-on-this-day__ago">47 years ago today — <span class="c-gig-on-this-day__what">The Undertones played Harp Bar, Belfast</span></span>');
    expect(html).toContain("1 year ago today");
  });

  it("shows a Gig's set list, support and gallery through the gig Detail layout", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishGigWith(owner, artist.id, {
      date: "1979-12-10",
      venue: "Harp Bar",
      supportActs: "Rudi",
      setList: "Jimmy Jimmy\nTeenage Kicks",
      galleryUrl: "/photos/harp-bar",
    });
    const layout = await createDetailLayout(db, owner, site.id, "gig");
    await publishPage(db, owner, layout.id);

    const shown = await visit(site, "/gigs/1979-12-10-harp-bar");
    expect(shown.title).toBe("Harp Bar, Belfast, Monday 10 December 1979");
    expect(shown.html).toContain("<h1>Harp Bar</h1>");
    expect(shown.html).toContain("<ol><li>Jimmy Jimmy</li><li>Teenage Kicks</li></ol>");
    expect(shown.html).toContain("<li>Rudi</li>");
    expect(shown.html).toContain('href="/photos/harp-bar"');
  });

  it("leaves cancelled and postponed Gigs out of the next gig banner query", async () => {
    const { owner, artist } = await givenArtistSite();
    await publishGigWith(owner, artist.id, { date: "2026-12-11", venue: "Cancelled Hall", status: "cancelled" });
    await publishGigWith(owner, artist.id, { date: "2026-12-12", venue: "Moved Hall", status: "postponed" });
    await publishGigWith(owner, artist.id, { date: "2026-12-13", venue: "Real Hall" });
    const [next] = await upcomingGigs(db, artist.id, "2026-12-10", 1, { goingAhead: true });
    expect(next.venue).toBe("Real Hall");
  });
});

describe("on this day dates", () => {
  it("shows 29 February Gigs on 28 February in years without one", () => {
    expect(onThisDayDates("2027-02-28")).toEqual(["02-28", "02-29"]);
    expect(onThisDayDates("2028-02-28")).toEqual(["02-28"]);
    expect(onThisDayDates("2028-02-29")).toEqual(["02-29"]);
    expect(onThisDayDates("2026-12-10")).toEqual(["12-10"]);
  });
});
