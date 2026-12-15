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

export function gigEvent(gig: SiteGig, artistName: string) {
  const address = gig.city || gig.country ? { address: { "@type": "PostalAddress", ...(gig.city ? { addressLocality: gig.city } : {}), ...(gig.country ? { addressCountry: gig.country } : {}) } } : {};
  const where = gig.city ? `${gig.venue}, ${gig.city}` : gig.venue;
  return {
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: artistName ? `${artistName} at ${where}` : where,
    startDate: gig.time ? `${gig.date}T${gig.time}` : gig.date,
    eventStatus: EVENT_STATUS[gig.status] ?? "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: { "@type": "Place", name: gig.venue, ...address },
    performer: [...(artistName ? [artistName] : []), ...gig.supportActs].map((name) => ({ "@type": "MusicGroup", name })),
    ...(gig.ticketUrl && gig.status !== "cancelled"
      ? { offers: { "@type": "Offer", url: gig.ticketUrl, availability: gig.status === "sold-out" ? "https://schema.org/SoldOut" : "https://schema.org/InStock" } }
      : {}),
  };
}

/** JSON-LD for a script element: `<` escaped, so no text in it can close the element. */
export function jsonLdScript(data: unknown) {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}
