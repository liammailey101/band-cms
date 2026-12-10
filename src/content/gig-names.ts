import type { GigDraft, GigStatus } from "../db/schema";

/** How Gigs are named and described wherever they show: Sites, admin screens and page titles. */

export const GIG_STATUS_LABELS: Record<GigStatus, string> = {
  "tickets-soon": "Tickets soon",
  "on-sale": "On sale",
  "sold-out": "Sold out",
  free: "Free entry",
  postponed: "Postponed",
  cancelled: "Cancelled",
};

/** "Ulster Hall, Belfast". */
export function gigName(gig: Pick<GigDraft, "venue" | "city">) {
  return gig.city ? `${gig.venue}, ${gig.city}` : gig.venue;
}

/** "Belfast, UK": where a Gig is, beyond its venue. */
export function gigPlace(gig: Pick<GigDraft, "city" | "country">) {
  return [gig.city, gig.country].filter(Boolean).join(", ");
}
