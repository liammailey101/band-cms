import type { ContentType } from "../db/schema";
import type { ComponentSpec, WireframePage } from "./component-specs";

/**
 * Page wireframes (CONTEXT.md, ADR 0014): a few look-free arrangements of
 * Components for each kind of Page. The AI site creator picks one per Page;
 * a Designer can try another for that Page and keep the Site's look. Each is
 * data only, from library Components with ordinary settings, and is checked
 * by page-wireframes.test.ts and, with Sample content, by axe in CI.
 */

/** Each kind of Page a Site can have, with the address and menu label it gets. */
export const PAGE_KINDS = {
  home: { path: "/", title: "Home", nav: "Home" },
  news: { path: "/news", title: "News", nav: "News" },
  gigs: { path: "/gigs", title: "Gigs", nav: "Gigs" },
  releases: { path: "/releases", title: "Music", nav: "Music" },
  songs: { path: "/songs", title: "Songs", nav: "Songs" },
  photos: { path: "/photos", title: "Photos", nav: "Photos" },
  videos: { path: "/videos", title: "Videos", nav: "Videos" },
  about: { path: "/about", title: "About", nav: "About" },
  lineup: { path: "/line-up", title: "Line-up", nav: "Line-up" },
  press: { path: "/press", title: "Press", nav: "Press" },
  epk: { path: "/press-kit", title: "Press kit", nav: "Press kit" },
  "fan-club": { path: "/fan-club", title: "Fan club", nav: "Fan club" },
  "mailing-list": { path: "/mailing-list", title: "Mailing list", nav: "Mailing list" },
  enquiry: { path: "/contact", title: "Contact", nav: "Contact" },
  "book-us": { path: "/book", title: "Book us", nav: "Book us" },
  links: { path: "/links", title: "Links", nav: null },
  search: { path: "/search", title: "Search", nav: null },
  countdown: { path: "/launch", title: "Coming soon", nav: null },
} as const satisfies Record<string, { path: string; title: string; nav: string | null }>;

export type PageKind = keyof typeof PAGE_KINDS;

export type PageWireframe = {
  id: string;
  kind: PageKind;
  name: string;
  /** What it is, for the creator choosing one and Designers trying another. */
  description: string;
  /** The Page's Components, under its kind's address and title. */
  components: ComponentSpec[];
  /** How one item of this kind's Content type is shown (its Detail layout), for list Pages. */
  detail?: { contentType: ContentType; layout: WireframePage };
};

/** A Page's title as its main heading, in a short band with no picture. */
export const pageTitle = (heading: string): ComponentSpec => ({ type: "hero-banner", props: { heading, headingLevel: "1", height: "short" } });

const NEWS_ARTICLE: PageWireframe["detail"] = {
  contentType: "news",
  layout: { path: "/news/{slug}", title: "News post", components: [{ type: "news-post-header" }, { type: "news-post-cover" }, { type: "news-post-body" }] },
};
const GIG_DETAIL: PageWireframe["detail"] = {
  contentType: "gig",
  layout: { path: "/gigs/{slug}", title: "Gig", components: [{ type: "gig-header" }, { type: "gig-support" }, { type: "gig-setlist" }, { type: "gig-gallery" }] },
};
const RELEASE_DETAIL: PageWireframe["detail"] = {
  contentType: "release",
  layout: {
    path: "/releases/{slug}",
    title: "Release",
    components: [
      { type: "release-header" },
      { type: "columns", props: { count: "2", widths: "fit-first" }, slots: [[{ type: "release-artwork", props: { width: "content" } }], [{ type: "release-links" }, { type: "release-tracklist" }]] },
      { type: "release-story" },
      { type: "release-credits" },
    ],
  },
};
const SONG_DETAIL: PageWireframe["detail"] = {
  contentType: "song",
  layout: { path: "/songs/{slug}", title: "Song", components: [{ type: "song-header" }, { type: "song-notes" }, { type: "song-lyrics" }, { type: "song-releases" }] },
};
/** A photo gallery's own Page, its photos in the given layout, each opening larger in the lightbox (a modal dialog). */
const galleryDetail = (layout: "grid" | "masonry" | "carousel"): PageWireframe["detail"] => ({
  contentType: "photo-gallery",
  layout: { path: "/photos/{slug}", title: "Photo gallery", components: [{ type: "photo-gallery-header" }, { type: "photo-gallery", props: { layout, lightbox: true } }] },
});
const videoDetail = (layout: "list" | "posters"): PageWireframe["detail"] => ({
  contentType: "video-gallery",
  layout: { path: "/videos/{slug}", title: "Video gallery", components: [{ type: "video-gallery-header" }, { type: "video-gallery", props: { layout } }] },
});

export const PAGE_WIREFRAMES: PageWireframe[] = [
  {
    id: "hero-led",
    kind: "home",
    name: "Hero-led",
    description: "The Artist's photo and name first, then the next gig, the latest release, the latest news and the mailing list.",
    components: [
      { type: "artist-hero", props: { showName: true, showShortBio: true } },
      { type: "gig-next" },
      { type: "release-latest" },
      { type: "news-latest", props: { moreLink: "/news" } },
      { type: "mailing-list" },
    ],
  },
  {
    id: "release-led",
    kind: "home",
    name: "Release-led",
    description: "The latest release (or the next one coming) leads, its title the Page's heading, then the next few gigs and the news.",
    components: [
      { type: "release-latest", props: { heading: "New music", includeUpcoming: true, titleLevel: "h1" } },
      { type: "gig-upcoming", props: { heading: "Live", limit: 3, layout: "line", moreLink: "/gigs", moreLabel: "All gigs", hideWhenEmpty: true } },
      { type: "news-latest", props: { moreLink: "/news" } },
      { type: "mailing-list" },
    ],
  },
  {
    id: "tour-led",
    kind: "home",
    name: "Tour-led",
    description: "The Artist's name, the next gig as a banner, then the tour dates as a table, then the latest release.",
    components: [
      { type: "artist-hero", props: { showName: true, showShortBio: false } },
      { type: "gig-next" },
      { type: "gig-upcoming", props: { heading: "More dates", limit: 10, layout: "table", leaveOutNext: true, moreLink: "/gigs", moreLabel: "All gigs", hideWhenEmpty: true } },
      { type: "release-latest" },
      { type: "mailing-list" },
    ],
  },
  {
    id: "link-hub",
    kind: "home",
    name: "Link hub",
    description: "One column of big links under the Artist's name: the latest release, next gigs, latest news and the Artist's own links.",
    components: [{ type: "link-list", props: { heading: "{name}", headingLevel: "h1", showRelease: true, gigs: 3, news: 1 } }],
  },
  {
    id: "news-card-grid",
    kind: "news",
    name: "Card grid",
    description: "News posts as cards, each a cover under its heading in source (shown above it), several to a row, paged.",
    components: [pageTitle("News"), { type: "news-list", props: { layout: "cards" } }],
    detail: NEWS_ARTICLE,
  },
  {
    id: "news-feature-grid",
    kind: "news",
    name: "Feature + grid",
    description: "The newest posts lead the first page in columns with their covers, then the rest as cards.",
    components: [pageTitle("News"), { type: "news-list", props: { layout: "cards", leadingPosts: 3, pageSize: 12 } }],
    detail: NEWS_ARTICLE,
  },
  {
    id: "news-text-index",
    kind: "news",
    name: "Text index",
    description: "A dated list of headlines, no pictures, many to a page.",
    components: [pageTitle("News"), { type: "news-list", props: { layout: "headlines", pageSize: 30 } }],
    detail: NEWS_ARTICLE,
  },
  {
    id: "gigs-date-list",
    kind: "gigs",
    name: "Date list",
    description: "Upcoming gigs one to a row, each with its date, venue, town and tickets, then the past gigs the same way.",
    components: [pageTitle("Gigs"), { type: "gig-upcoming" }, { type: "gig-archive", props: { heading: "Past gigs", showFilters: false } }],
    detail: GIG_DETAIL,
  },
  {
    id: "gigs-table",
    kind: "gigs",
    name: "Table",
    description: "Upcoming and past gigs as tables, with Date, Venue, Place and Tickets columns.",
    components: [pageTitle("Gigs"), { type: "gig-upcoming", props: { layout: "table" } }, { type: "gig-archive", props: { heading: "Past gigs", showFilters: false, layout: "table" } }],
    detail: GIG_DETAIL,
  },
  {
    id: "gigs-next-banner",
    kind: "gigs",
    name: "Next-gig banner + list",
    description: "The next gig as a banner, then the rest one to a line.",
    components: [pageTitle("Gigs"), { type: "gig-next" }, { type: "gig-upcoming", props: { heading: "More dates", layout: "line", leaveOutNext: true } }],
    detail: GIG_DETAIL,
  },
  {
    id: "gigs-archive",
    kind: "gigs",
    name: "Archive with filters",
    description: "A short list of what's coming, then every past gig a page at a time, which visitors can filter by year and venue.",
    components: [
      pageTitle("Gigs"),
      { type: "gig-upcoming", props: { layout: "line", limit: 10 } },
      { type: "gig-archive", props: { heading: "Gig archive", showFilters: true, pageSize: 50 } },
    ],
    detail: GIG_DETAIL,
  },
  {
    id: "releases-cover-grid",
    kind: "releases",
    name: "Cover grid",
    description: "Every release as its cover with the title under it, several to a row.",
    components: [pageTitle("Music"), { type: "release-discography", props: { heading: "" } }],
    detail: RELEASE_DETAIL,
  },
  {
    id: "releases-latest-spotlight",
    kind: "releases",
    name: "Latest spotlight + grid",
    description: "The newest release (or the next one coming) large with its Listen button, then every release as a cover grid.",
    components: [
      pageTitle("Music"),
      { type: "release-latest", props: { heading: "Latest", includeUpcoming: true, titleLevel: "h2" } },
      { type: "release-discography", props: { heading: "All releases" } },
    ],
    detail: RELEASE_DETAIL,
  },
  {
    id: "releases-text-discography",
    kind: "releases",
    name: "Text discography",
    description: "Every release by kind: its kind, year and label above its title, no pictures, one under another.",
    components: [pageTitle("Music"), { type: "release-discography", props: { heading: "", layout: "text", groupByType: true } }],
    detail: RELEASE_DETAIL,
  },
  {
    id: "songs-a-z",
    kind: "songs",
    name: "A–Z index",
    description: "Every song by its first letter, A to Z, each linking to its own Page with the lyrics.",
    components: [pageTitle("Songs"), { type: "song-list", props: { heading: "", layout: "letters" } }],
    detail: SONG_DETAIL,
  },
  {
    id: "songs-plain-list",
    kind: "songs",
    name: "Plain list",
    description: "Every song in one list, with who wrote it, each linking to its own Page.",
    components: [pageTitle("Songs"), { type: "song-list", props: { heading: "", layout: "list", showWriters: true } }],
    detail: SONG_DETAIL,
  },
  {
    id: "photos-gallery-grid",
    kind: "photos",
    name: "Gallery card grid",
    description: "Every photo gallery as a card with its cover picture, several to a row. A gallery's own Page shows its photos as a grid.",
    components: [pageTitle("Photos"), { type: "photo-gallery-list", props: { heading: "", layout: "cards" } }],
    detail: galleryDetail("grid"),
  },
  {
    id: "photos-feature-grid",
    kind: "photos",
    name: "Feature + grid",
    description: "The newest gallery across the whole row with a few of its photos, then the rest as cards. A gallery's own Page shows its photos as masonry, each its own shape.",
    components: [pageTitle("Photos"), { type: "photo-gallery-list", props: { heading: "", layout: "cards", featureFirst: true, previews: 3 } }],
    detail: galleryDetail("masonry"),
  },
  {
    id: "photos-reel",
    kind: "photos",
    name: "Gallery list + reel",
    description: "Every photo gallery with its cover, title and date. A gallery's own Page shows its photos in one row the visitor scrolls sideways.",
    components: [pageTitle("Photos"), { type: "photo-gallery-list", props: { heading: "" } }],
    detail: galleryDetail("carousel"),
  },
  {
    id: "videos-poster-grid",
    kind: "videos",
    name: "Poster grid",
    description: "Every video gallery as its poster picture with the title under it, several to a row. A gallery's own Page shows its videos as stills, each playing in a pop-up.",
    components: [pageTitle("Videos"), { type: "video-gallery-list", props: { heading: "" } }],
    detail: videoDetail("posters"),
  },
  {
    id: "videos-feature-list",
    kind: "videos",
    name: "Feature + list",
    description: "The newest video gallery large with its description, then the rest one to a row. A gallery's own Page shows one large video after another.",
    components: [pageTitle("Videos"), { type: "video-gallery-list", props: { heading: "", layout: "list", featureFirst: true, showDescriptions: true } }],
    detail: videoDetail("list"),
  },
  {
    id: "about-story",
    kind: "about",
    name: "Full story",
    description: "The Artist's biography, then the line-up, press quotes and links to follow.",
    components: [pageTitle("About"), { type: "artist-bio" }, { type: "lineup-grid" }, { type: "press-quotes" }, { type: "artist-links", props: { heading: "Follow" } }],
  },
  {
    id: "search-page",
    kind: "search",
    name: "Search",
    description: "A search box and its results.",
    components: [pageTitle("Search"), { type: "site-search", props: { aboutPage: "/about" } }],
  },
];
