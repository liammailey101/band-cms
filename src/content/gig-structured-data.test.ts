import { describe, expect, it } from "vitest";
import { gigEvent } from "./gig-structured-data";
import { jsonLdScript } from "./json-ld";
import type { SiteGig } from "./gigs-public";

const gig: SiteGig = {
  id: "g1",
  slug: "ulster-hall-2027",
  date: "2027-05-03",
  time: "19:30",
  venue: "Ulster Hall",
  city: "Belfast",
  country: "UK",
  ticketUrl: "https://tickets.example.com/ulster",
  status: "on-sale",
  supportActs: ["The Starjets"],
  setList: [],
  galleryUrl: null,
};

describe("Gig structured data", () => {
  it("describes a Gig as a schema.org MusicEvent search engines can list", () => {
    expect(gigEvent(gig, "The Undertones")).toEqual({
      "@context": "https://schema.org",
      "@type": "MusicEvent",
      name: "The Undertones at Ulster Hall, Belfast",
      startDate: "2027-05-03T19:30",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: { "@type": "Place", name: "Ulster Hall", address: { "@type": "PostalAddress", addressLocality: "Belfast", addressCountry: "UK" } },
      performer: [{ "@type": "MusicGroup", name: "The Undertones" }, { "@type": "MusicGroup", name: "The Starjets" }],
      offers: { "@type": "Offer", url: "https://tickets.example.com/ulster", availability: "https://schema.org/InStock" },
    });
  });

  it("says when a Gig is sold out, cancelled or postponed, and leaves out what it doesn't know", () => {
    expect(gigEvent({ ...gig, status: "sold-out" }, "X").offers).toMatchObject({ availability: "https://schema.org/SoldOut" });
    expect(gigEvent({ ...gig, status: "cancelled" }, "X").eventStatus).toBe("https://schema.org/EventCancelled");
    expect(gigEvent({ ...gig, status: "postponed" }, "X").eventStatus).toBe("https://schema.org/EventPostponed");
    const bare = gigEvent({ ...gig, time: null, city: "", country: "", ticketUrl: null, supportActs: [], status: "tickets-soon" }, "");
    expect(bare).toMatchObject({ name: "Ulster Hall", startDate: "2027-05-03", location: { "@type": "Place", name: "Ulster Hall", address: "Ulster Hall" } });
    // Tickets not on sale yet: no offer.
    expect(bare).not.toHaveProperty("offers");
    expect(gigEvent({ ...gig, status: "tickets-soon" }, "X")).not.toHaveProperty("offers");
    expect(gigEvent({ ...gig, status: "postponed" }, "X")).not.toHaveProperty("offers");
    expect(bare.performer).toEqual([]);
  });

  it("is written so no text in it can end the script element it sits in", () => {
    const html = jsonLdScript({ name: "</script><script>alert(1)</script>" });
    expect(html).not.toContain("</script>");
    expect(JSON.parse(html.replaceAll("\\u003c", "<"))).toEqual({ name: "</script><script>alert(1)</script>" });
  });
});
