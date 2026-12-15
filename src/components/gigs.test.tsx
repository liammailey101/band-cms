import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SiteGig } from "../content/gigs-public";
import { GigArchive, GigHeader, GigUpcoming } from "./gigs";

const gig = (n: number, extra: Partial<SiteGig> = {}): SiteGig & { href: string | null } => ({
  id: `g${n}`,
  slug: `gig-${n}`,
  date: `2027-05-0${n}`,
  time: null,
  venue: `Hall ${n}`,
  city: "Leeds",
  country: "UK",
  ticketUrl: "https://tickets.example.com/",
  status: "on-sale",
  supportActs: [],
  setList: [],
  galleryUrl: null,
  href: `/gigs/gig-${n}`,
  ...extra,
});

const showing = { showSummary: false, pagerAt: "below", noun: "", emptyText: "", hideWhenEmpty: false, leaveOutNext: false } as const;

describe("Gig lists as a table", () => {
  it("head each column with th scope=col and each row with its date, naming the show on each ticket link and status in words", () => {
    const html = renderToStaticMarkup(
      <GigUpcoming
        heading="Tour dates"
        limit={10}
        showSupport={false}
        paged={false}
        pageParam=""
        anchor=""
        moreLink=""
        moreLabel=""
        layout="table"
        {...showing}
        data={{ gigs: [gig(1), gig(2, { status: "sold-out" })], basePath: "/gigs", artistName: "The Undertones" }}
      />,
    );
    expect(html).toContain('<table class="c-gig-upcoming__table"><caption class="bc-visually-hidden">Tour dates</caption>');
    expect(html).toContain('<th scope="col">Date</th><th scope="col">Venue</th><th scope="col">Place</th><th scope="col">Tickets</th>');
    expect(html).toMatch(/<th scope="row" class="c-gig-upcoming__date"><time dateTime="2027-05-01">/);
    expect(html).toContain('<a href="/gigs/gig-1">Hall 1</a>');
    expect(html).toContain('Tickets<span class="bc-visually-hidden"> for Hall 1, Leeds, ');
    expect(html).toContain(">Sold out<");
  });

  it("say in words when a past Gig didn't go ahead", () => {
    const html = renderToStaticMarkup(
      <GigArchive
        heading=""
        pageSize={25}
        showFilters={false}
        pageParam=""
        anchor=""
        layout="table"
        {...showing}
        data={{ gigs: [gig(1, { status: "cancelled" })], total: 1, years: [], filter: { year: null, venue: "" }, basePath: "/gigs", query: "", paging: { pageNumber: 1, pageCount: 1 } }}
      />,
    );
    expect(html).toContain('<caption class="bc-visually-hidden">Past gigs</caption>');
    expect(html).toContain(" (cancelled)");
    expect(html).not.toContain(">Tickets<");
  });
});

describe("Gig structured data on the Page", () => {
  it("lists the upcoming Gigs as MusicEvents, and the Gig a Detail layout shows as one", () => {
    const list = renderToStaticMarkup(
      <GigUpcoming heading="" limit={10} showSupport={false} paged={false} pageParam="" anchor="" moreLink="" moreLabel="" layout="stacked" {...showing} data={{ gigs: [gig(1), gig(2)], basePath: "/gigs", artistName: "The Undertones" }} />,
    );
    const events = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(list)![1]);
    expect(events.map((e: { name: string }) => e.name)).toEqual(["The Undertones at Hall 1, Leeds", "The Undertones at Hall 2, Leeds"]);

    const detail = renderToStaticMarkup(<GigHeader showTickets data={{ ...gig(1), artistName: "The Undertones" }} />);
    expect(JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(detail)![1])).toMatchObject({ "@type": "MusicEvent", startDate: "2027-05-01" });
  });
});
