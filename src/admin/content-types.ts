import type { ContentType } from "../db/schema";

/**
 * How the admin names and finds each Content type: its item and items, its
 * Detail layout, what that layout's preview shows, and the section of an
 * Artist's admin where its items live (`/artists/<artist>/<section>/<item>`).
 * Adding a Content type means one entry here (and its Detail items in
 * src/sites/resolve-path.ts and layout start in src/page-builder/page-builder.ts).
 */
export const CONTENT_TYPES = {
  news: { item: "News post", items: "News posts", layout: "News post layout", sample: "the newest News post", section: "news" },
  gig: { item: "Gig", items: "Gigs", layout: "Gig layout", sample: "the next Gig (or the latest)", section: "gigs" },
  release: { item: "Release", items: "Releases", layout: "Release layout", sample: "the latest Release out (or the next one)", section: "releases" },
  "photo-gallery": { item: "Photo gallery", items: "Photo galleries", layout: "Photo gallery layout", sample: "the newest Photo gallery", section: "photo-galleries" },
  "video-gallery": { item: "Video gallery", items: "Video galleries", layout: "Video gallery layout", sample: "the newest Video gallery", section: "video-galleries" },
  song: { item: "Song", items: "Songs", layout: "Song layout", sample: "the first Song by title", section: "songs" },
} as const satisfies Record<ContentType, { item: string; items: string; layout: string; sample: string; section: string }>;

/** The admin section of a Content type's items, such as "photo-galleries". */
export type ContentSection = (typeof CONTENT_TYPES)[ContentType]["section"];

