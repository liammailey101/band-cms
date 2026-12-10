import type { ContentType } from "@/db/schema";

/** How admin screens name each Content type's items and Detail layout. */
export const CONTENT_TYPE_NAMES: Record<ContentType, { items: string; layout: string; sample: string }> = {
  news: { items: "News posts", layout: "News post layout", sample: "the newest News post" },
  gig: { items: "Gigs", layout: "Gig layout", sample: "the next Gig (or the latest)" },
  release: { items: "Releases", layout: "Release layout", sample: "the latest Release out (or the next one)" },
  "photo-gallery": { items: "Photo galleries", layout: "Photo gallery layout", sample: "the newest Photo gallery" },
};
