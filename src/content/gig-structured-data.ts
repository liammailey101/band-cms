import { gigStart } from "./gig-names";
import type { SiteGig } from "./gigs-public";

/**
 * A Gig as schema.org structured data (a MusicEvent), so search engines can
 * list it with its date, place and tickets. Gig Components put it on the
 * Page as JSON-LD.
 */

const EVENT_STATUS: Partial<Record<SiteGig["status"], string>> = {
  cancelled: "https://schema.org/EventCancelled",
  postponed: "https://schema.org/EventPostponed",
};

const OFFER_AVAILABILITY: Partial<Record<SiteGig["status"], string>> = {
  "on-sale": "https://schema.org/InStock",
  "sold-out": "https://schema.org/SoldOut",
  free: "https://schema.org/InStock",
};

export function gigEvent(gig: SiteGig, artistName: string) {
  // Search engines need an address: the town and country where known, else the venue's name.
  const address = gig.city || gig.country ? { "@type": "PostalAddress", ...(gig.city ? { addressLocality: gig.city } : {}), ...(gig.country ? { addressCountry: gig.country } : {}) } : gig.venue;
  const where = gig.city ? `${gig.venue}, ${gig.city}` : gig.venue;
  return {
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: artistName ? `${artistName} at ${where}` : where,
    startDate: gigStart(gig),
    eventStatus: EVENT_STATUS[gig.status] ?? "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", name: gig.venue, address },
    performer: [...(artistName ? [artistName] : []), ...gig.supportActs].map((name) => ({ "@type": "MusicGroup", name })),
    // An offer only while tickets are on sale or gone; not before they go on sale, nor for a Gig that isn't going ahead.
    ...(gig.ticketUrl && OFFER_AVAILABILITY[gig.status] ? { offers: { "@type": "Offer", url: gig.ticketUrl, availability: OFFER_AVAILABILITY[gig.status] } } : {}),
  };
}

/** JSON-LD for a script element: `<` escaped, so no text in it can close the element. */
export function jsonLdScript(data: unknown) {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}
