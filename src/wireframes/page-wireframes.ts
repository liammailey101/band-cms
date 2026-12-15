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
const GALLERY_DETAIL: PageWireframe["detail"] = {
  contentType: "photo-gallery",
  layout: { path: "/photos/{slug}", title: "Photo gallery", components: [{ type: "photo-gallery-header" }, { type: "photo-gallery", props: { layout: "grid" } }] },
};
const VIDEO_DETAIL: PageWireframe["detail"] = {
  contentType: "video-gallery",
  layout: { path: "/videos/{slug}", title: "Video gallery", components: [{ type: "video-gallery-header" }, { type: "video-gallery" }] },
};

export const PAGE_WIREFRAMES: PageWireframe[] = [
  {
    id: "hero-led",
    kind: "home",
    name: "Hero-led",
    description: "The Artist's photo and name first, then the next gig, the latest release and the latest news.",
    components: [
      { type: "artist-hero", props: { showName: true, showShortBio: true } },
      { type: "gig-next" },
      { type: "release-latest" },
      { type: "news-latest", props: { moreLink: "/news" } },
      { type: "mailing-list" },
    ],
  },
  {
    id: "news-card-grid",
    kind: "news",
    name: "Card grid",
    description: "News posts as cards, each a picture under its heading, several to a row, paged.",
    components: [pageTitle("News"), { type: "news-list", props: { layout: "cards" } }],
    detail: NEWS_ARTICLE,
  },
  {
    id: "gigs-date-list",
    kind: "gigs",
    name: "Date list",
    description: "Upcoming gigs one to a row, each with its date, venue, town and tickets, then the archive of past gigs.",
    components: [pageTitle("Gigs"), { type: "gig-upcoming" }, { type: "gig-archive", props: { heading: "Past gigs" } }],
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
    id: "photos-gallery-grid",
    kind: "photos",
    name: "Gallery card grid",
    description: "Every photo gallery as a card with its cover picture, several to a row.",
    components: [pageTitle("Photos"), { type: "photo-gallery-list", props: { heading: "" } }],
    detail: GALLERY_DETAIL,
  },
  {
    id: "videos-poster-grid",
    kind: "videos",
    name: "Poster grid",
    description: "Every video gallery as its poster picture with the title under it, several to a row.",
    components: [pageTitle("Videos"), { type: "video-gallery-list", props: { heading: "" } }],
    detail: VIDEO_DETAIL,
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
