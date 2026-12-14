import { randomUUID } from "node:crypto";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { ContentType, PageDraft } from "../db/schema";
import type { SiteTheme } from "../themes/themes";
import { DEFAULT_TOKENS } from "../themes/tokens";

/**
 * Base templates (CONTEXT.md): ready-made Pages, Detail layouts, a Site frame
 * and a Theme that a new Site starts from. They are built only from library
 * Components with ordinary settings, so everything a template makes is an
 * editable copy, with no link back to the template. Each one is checked by
 * base-templates.test.ts against the Component library and Theme rules.
 */

/** One Component in a template: its type, the settings that differ from its defaults, and what each slot holds (layout Components only). */
export type ComponentSpec = { type: string; props?: Record<string, unknown>; slots?: ComponentSpec[][] };

export type TemplatePage = { path: string; title: string; components: ComponentSpec[] };

export type BaseTemplate = {
  id: string;
  name: string;
  /** What it looks like, for the owner choosing one. */
  description: string;
  theme: SiteTheme;
  /** The Site frame: header, the Page content place, footer and the rest. */
  frame: ComponentSpec[];
  /** The Pages, including the home Page at "/" (titled with the Site's name when made). */
  pages: TemplatePage[];
  detailLayouts: Partial<Record<ContentType, TemplatePage>>;
};

type DraftComponent = PageDraft["components"][number];

/**
 * A template's Components as a Page's Draft holds them: in order, each with
 * a new id, its defaults overlaid with the template's settings, and those in
 * a layout Component naming it as parent.
 */
export function componentsOf(specs: ComponentSpec[], registry: ComponentRegistry = componentRegistry, newId: () => string = randomUUID): DraftComponent[] {
  const placed: DraftComponent[] = [];
  const add = (spec: ComponentSpec, inside?: { parent: string; slot: number }) => {
    const definition = registry.get(spec.type);
    if (!definition) throw new Error(`Base template Component "${spec.type}" is not in the library`);
    const id = newId();
    placed.push({ id, type: spec.type, props: { ...structuredClone(definition.defaults), ...spec.props }, ...(inside ?? {}) });
    spec.slots?.forEach((slot, index) => slot.forEach((child) => add(child, { parent: id, slot: index })));
  };
  specs.forEach((spec) => add(spec));
  return placed;
}

/** A Page's title band: its name as the main heading, over the Theme's colours. */
const titleBand = (heading: string, text = ""): ComponentSpec => ({ type: "hero-banner", props: { heading, headingLevel: "1", text } });

const NAVIGATION = ["Home | /", "News | /news", "Gigs | /gigs", "Music | /releases", "Photos | /photos", "Videos | /videos", "About | /about"].join("\n");
const FOOTER_LINKS = ["Search | /search", "Privacy | /privacy", "Cookies | /cookies", "Accessibility | /accessibility"].join("\n");

/** Lines everything up in one content-width column (a Theme token), as the header and news lists already are. Shared by every template. */
const ONE_COLUMN_CSS = `/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
.c-hero-banner--medium {
  min-height: 0;
  background: var(--bc-color-surface);
}
.c-hero-banner__panel {
  width: 100%;
  max-width: var(--bc-content-width);
  margin: 0 auto;
  padding: var(--bc-space-6) var(--bc-space-3) var(--bc-space-4);
  background: none;
}
.c-gig-upcoming,
.c-gig-archive,
.c-gig-on-this-day {
  max-width: var(--bc-content-width);
}
.c-gig-next,
.c-release-latest {
  padding-inline: max(var(--bc-space-3), calc((100% - var(--bc-content-width)) / 2 + var(--bc-space-3)));
}`;

/** The Artist hero's name, bio and button laid over the foot of its picture, on a fade dark enough to read over any photo. */
const NAME_OVER_PHOTO_CSS = `.c-artist-hero__text {
  position: absolute;
  inset-inline: 0;
  inset-block-end: 0;
  max-width: none;
  margin: 0;
  padding: var(--bc-space-6) max(var(--bc-space-3), calc((100% - var(--bc-content-width)) / 2 + var(--bc-space-3))) var(--bc-space-4);
  /* At least 75% black behind every line of text (WCAG 1.4.3 over any photo), fading out only above it. */
  background: linear-gradient(to top, rgb(0 0 0 / 0.85), rgb(0 0 0 / 0.75) calc(100% - var(--bc-space-6)), rgb(0 0 0 / 0));
  color: #ffffff;
  --bc-heading-ink: currentColor;
}`;

/** The frame every R1 template starts with: header with the main navigation, the Page content, footer with the legal pages. */
const FRAME: ComponentSpec[] = [
  { type: "header", props: { navigation: NAVIGATION } },
  { type: "page-content" },
  { type: "footer", props: { links: FOOTER_LINKS } },
];

/** The Pages every R1 template has besides its home Page, each under a title band. */
const INNER_PAGES: TemplatePage[] = [
  { path: "/news", title: "News", components: [titleBand("News"), { type: "news-list", props: { layout: "cards" } }] },
  { path: "/gigs", title: "Gigs", components: [titleBand("Gigs"), { type: "gig-upcoming" }, { type: "gig-archive", props: { heading: "Past gigs" } }] },
  { path: "/releases", title: "Music", components: [titleBand("Music"), { type: "release-discography", props: { heading: "" } }] },
  { path: "/photos", title: "Photos", components: [titleBand("Photos"), { type: "photo-gallery-list", props: { heading: "" } }] },
  { path: "/videos", title: "Videos", components: [titleBand("Videos"), { type: "video-gallery-list", props: { heading: "" } }] },
  {
    path: "/about",
    title: "About",
    components: [titleBand("About"), { type: "artist-bio" }, { type: "lineup-grid" }, { type: "press-quotes" }, { type: "artist-links", props: { heading: "Follow" } }],
  },
  { path: "/search", title: "Search", components: [titleBand("Search"), { type: "site-search", props: { aboutPage: "/about" } }] },
];

/** The Detail layouts every R1 template starts with: each Content type's item Components under its usual address. */
const DETAIL_LAYOUTS: BaseTemplate["detailLayouts"] = {
  news: { path: "/news/{slug}", title: "News post", components: [{ type: "news-post-header" }, { type: "news-post-cover" }, { type: "news-post-body" }] },
  gig: {
    path: "/gigs/{slug}",
    title: "Gig",
    components: [{ type: "gig-header" }, { type: "gig-support" }, { type: "gig-setlist" }, { type: "gig-gallery" }],
  },
  release: {
    path: "/releases/{slug}",
    title: "Release",
    components: [
      { type: "release-header" },
      { type: "columns", props: { count: "2", widths: "equal" }, slots: [[{ type: "release-artwork", props: { width: "content" } }], [{ type: "release-links" }, { type: "release-tracklist" }]] },
      { type: "release-story" },
      { type: "release-credits" },
    ],
  },
  "photo-gallery": { path: "/photos/{slug}", title: "Photo gallery", components: [{ type: "photo-gallery-header" }, { type: "photo-gallery", props: { layout: "masonry" } }] },
  "video-gallery": { path: "/videos/{slug}", title: "Video gallery", components: [{ type: "video-gallery-header" }, { type: "video-gallery" }] },
};

/**
 * Photo hero: the Artist's own photo full width under its name, then what's
 * next (gig, release, news), on a clean light page with bold condensed headings.
 */
const PHOTO_HERO: BaseTemplate = {
  id: "photo-hero",
  name: "Photo hero",
  description: "A full-width photo of the Artist with its name over it, then the next gig, latest release and news. Light, with bold condensed headings.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#ffffff",
      contentBackground: "#ffffff",
      surface: "#f4f4f5",
      text: "#18181b",
      headingText: "#18181b",
      mutedText: "#52525b",
      primary: "#c2410c",
      onPrimary: "#ffffff",
      link: "#9a3412",
      headingFont: "oswald",
      bodyFont: "inter",
      spacing: 8,
      radius: 2,
      buttonStyle: "solid",
    },
    customCss: `/* Photo hero: the Artist's name sits on the photo, over a dark fade so it stays readable. */
.c-artist-hero {
  position: relative;
  margin-block-end: 0;
  background: #18181b;
}
.c-artist-hero__image {
  height: min(80vh, 52rem);
  max-height: none;
}
${NAME_OVER_PHOTO_CSS}
.c-artist-hero:not(:has(.c-artist-hero__image)) .c-artist-hero__text {
  position: static;
  background: #18181b;
}
.c-artist-hero h1 {
  font-size: clamp(2.5rem, 8vw, 6rem);
  line-height: 1;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.c-artist-hero__bio {
  font-size: 1.125rem;
}
${ONE_COLUMN_CSS}
h1, h2 {
  text-transform: uppercase;
  letter-spacing: 0.02em;
}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "gig-next" },
        { type: "release-latest" },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list" },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/** Starting a Site with no Base template: a home Page and the default Theme. Offered first. */
export const BLANK_CHOICE = { id: "blank", name: "Blank", description: "Just a home Page and the default Theme, to build yourself." } as const;

/**
 * Release spotlight: the newest (or next) Release leads, big artwork and
 * Listen first, under a plain masthead of the Artist's name; then gigs and
 * news. Warm paper colours with serif headings.
 */
const RELEASE_SPOTLIGHT: BaseTemplate = {
  id: "release-spotlight",
  name: "Release spotlight",
  description: "The newest or next Release leads, with big artwork and a Listen button (Pre-save before release day), then gigs and news. Warm, with serif headings.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#fbf8f3",
      contentBackground: "#fbf8f3",
      surface: "#f1ebe1",
      text: "#1f1b16",
      headingText: "#1f1b16",
      mutedText: "#5c5348",
      primary: "#0f5f58",
      onPrimary: "#ffffff",
      link: "#0f5f58",
      headingFont: "dm-serif-display",
      bodyFont: "lora",
      spacing: 8,
      radius: 4,
      buttonStyle: "solid",
    },
    customCss: `/* Release spotlight: a slim photo masthead with the name below, then the Release as the star. */
.c-artist-hero {
  margin-block-end: 0;
  border-block-end: 1px solid var(--bc-color-text);
}
.c-artist-hero__image {
  height: min(36vh, 22rem);
}
.c-artist-hero__text {
  margin: 0 auto;
  padding: var(--bc-space-4) var(--bc-space-3);
  text-align: center;
}
.c-artist-hero h1 {
  font-size: clamp(2rem, 6vw, 4rem);
  line-height: 1.1;
}
.c-release-latest {
  justify-content: center;
  gap: var(--bc-space-6);
  padding-block: var(--bc-space-6);
}
.c-release-latest__artwork {
  width: min(28rem, 100%);
  box-shadow: 0 1rem 2.5rem rgb(31 27 22 / 0.25);
}
.c-release-latest__text {
  max-width: 28rem;
}
.c-release-latest__title {
  display: inline-block;
  margin-block: var(--bc-space-1);
  font-size: clamp(2rem, 5vw, 3.25rem);
  line-height: 1.1;
}
${ONE_COLUMN_CSS}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "release-latest", props: { heading: "New music", includeUpcoming: true } },
        { type: "gig-upcoming", props: { heading: "On tour", limit: 5 } },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list", props: { heading: "Hear it first", intro: "New music and tour news, straight to your inbox." } },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/**
 * Dark stage: black and neon, built round the live show: the next gig
 * leads under a big condensed name, then upcoming dates, the latest
 * release and news.
 */
const DARK_STAGE: BaseTemplate = {
  id: "dark-stage",
  name: "Dark stage",
  description: "Dark and loud, built round the live show: the next gig and tour dates lead, then the latest release and news. Black with a hot pink accent and tall condensed headings.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#0b0b0d",
      contentBackground: "#0b0b0d",
      surface: "#18181c",
      text: "#f5f5f4",
      headingText: "#f5f5f4",
      mutedText: "#b4b4b8",
      primary: "#e11d74",
      onPrimary: "#ffffff",
      link: "#ff7ab6",
      headingFont: "bebas-neue",
      bodyFont: "inter",
      spacing: 8,
      radius: 0,
      buttonStyle: "solid",
    },
    customCss: `/* Dark stage: the name huge, the photo dimmed behind it like stage lights. */
.c-artist-hero {
  position: relative;
  margin-block-end: 0;
  background: #000000;
}
.c-artist-hero__image {
  height: min(70vh, 44rem);
  max-height: none;
  opacity: 0.45;
}
.c-artist-hero__text {
  position: absolute;
  inset: auto 0 0;
  max-width: none;
  margin: 0;
  padding: var(--bc-space-4) max(var(--bc-space-3), calc((100% - var(--bc-content-width)) / 2 + var(--bc-space-3)));
  background: rgb(0 0 0 / 0.6);
}
.c-artist-hero:not(:has(.c-artist-hero__image)) .c-artist-hero__text {
  position: static;
}
.c-artist-hero h1 {
  font-size: clamp(3rem, 12vw, 9rem);
  line-height: 0.9;
  letter-spacing: 0.03em;
}
.c-gig-next {
  border-block: 4px solid var(--bc-color-primary);
  font-size: 1.125rem;
}
h1, h2 {
  letter-spacing: 0.04em;
}
h2 {
  font-size: 2.25rem;
}
/* Tall condensed letters need more size to read as easily as body text. */
h3 {
  font-size: 1.625rem;
  line-height: 1.1;
}
.c-release-latest__title {
  font-size: 2.5rem;
  line-height: 1.1;
}
${ONE_COLUMN_CSS}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: false } },
        { type: "gig-next", props: { heading: "Next show" } },
        { type: "gig-upcoming", props: { heading: "Tour dates", limit: 10 } },
        { type: "release-latest", props: { includeUpcoming: true } },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list" },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/** Cream paper, as a faint fractal-noise grain drawn by the browser (no file to load). */
const PAPER_GRAIN = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.42 0 0 0 0 0.32 0 0 0 0 0.18 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E")`;

/**
 * Heritage: for folk, roots and trad acts. Cream paper with a fine grain,
 * an ornate serif set like letterpress, and the Artist's photo and the
 * Line-up in mounted frames; gigs lead, then the record, words from the
 * press and news.
 */
const HERITAGE: BaseTemplate = {
  id: "heritage",
  name: "Heritage",
  description: "For folk, roots and trad acts: cream paper, an ornate letterpress serif and framed portraits, with the gigs coming up, the latest record and what the press say.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#efe4cc",
      contentBackground: "#f5edda",
      surface: "#ebdfc3",
      text: "#2b2116",
      headingText: "#3a2416",
      mutedText: "#5b4a36",
      primary: "#6e2a1c",
      onPrimary: "#fbf5e6",
      link: "#7a2e1d",
      headingFont: "playfair-display",
      bodyFont: "libre-baskerville",
      spacing: 8,
      radius: 0,
      buttonStyle: "outline",
    },
    customCss: `/* Heritage: cream paper, letterpress headings and framed portraits. */
.c-page-content,
.c-header,
.c-footer {
  background-image: ${PAPER_GRAIN};
}
.c-header {
  border-block-end: 3px double var(--bc-color-text);
}
.c-footer {
  border-block-start: 3px double var(--bc-color-text);
}
/* Letterpress: small capitals, widely spaced, with a light edge as if pressed into the paper. */
h1, h2 {
  font-variant-caps: small-caps;
  letter-spacing: 0.06em;
  text-shadow: 0 1px 0 rgb(255 255 255 / 0.55);
}
h2 {
  text-align: center;
}
/* A fleuron under each section heading (decorative only: nothing is read out). */
h2::after {
  content: "\\2766" / "";
  display: block;
  margin-block-start: var(--bc-space-1);
  font-size: 1.25rem;
  color: var(--bc-color-primary);
}
.c-header__name {
  font-variant-caps: small-caps;
  letter-spacing: 0.08em;
}
/* The Artist's photo as a mounted portrait: a cream mount, a thin rule and a soft shadow. */
.c-artist-hero {
  padding: var(--bc-space-6) var(--bc-space-3) var(--bc-space-4);
  text-align: center;
}
.c-artist-hero__image {
  width: min(34rem, 100%);
  height: auto;
  max-height: none;
  aspect-ratio: 4 / 5;
  margin-inline: auto;
  padding: var(--bc-space-2);
  border: 1px solid #8a6a43;
  outline: var(--bc-space-1) solid #fbf5e6;
  outline-offset: 0;
  background: #fbf5e6;
  box-shadow: 0 0 0 calc(var(--bc-space-1) + 1px) #8a6a43, 0 1.25rem 2.5rem rgb(58 36 22 / 0.3);
}
.c-artist-hero__text {
  max-width: 40rem;
  margin: var(--bc-space-4) auto 0;
}
.c-artist-hero h1 {
  font-size: clamp(2.5rem, 7vw, 5rem);
  line-height: 1.05;
}
.c-artist-hero__bio {
  font-size: 1.125rem;
  font-style: italic;
}
.c-lineup-grid__items {
  grid-template-columns: repeat(auto-fill, minmax(min(9rem, 100%), 1fr));
}
.c-lineup-grid__photo {
  padding: var(--bc-space-1);
  border: 1px solid #8a6a43;
  background: #fbf5e6;
  box-shadow: 0 0.5rem 1.25rem rgb(58 36 22 / 0.25);
}
.c-lineup-grid__member,
.c-lineup-grid__name {
  text-align: center;
}
.c-press-quotes blockquote {
  font-family: var(--bc-font-heading);
  font-size: 1.375rem;
  font-style: italic;
}
.c-release-latest__title {
  font-size: clamp(1.75rem, 4vw, 2.75rem);
  line-height: 1.1;
}
.c-release-latest__artwork {
  padding: var(--bc-space-1);
  border: 1px solid #8a6a43;
  background: #fbf5e6;
}
${ONE_COLUMN_CSS}
.c-hero-banner--medium {
  background: transparent;
}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "gig-upcoming", props: { heading: "Coming up", limit: 6, moreLink: "/gigs", moreLabel: "All gigs" } },
        { type: "release-latest", props: { heading: "The latest record", includeUpcoming: true } },
        { type: "press-quotes", props: { heading: "What they say", limit: 3 } },
        { type: "news-latest", props: { heading: "News from the road", moreLink: "/news" } },
        { type: "mailing-list", props: { heading: "Letters home", intro: "News of new songs and gigs near you, now and then." } },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

const BOOK_US_NAVIGATION = ["Home | /", "Set list | /set-list", "Reviews | /reviews", "Videos | /videos", "Photos | /photos", "Gigs | /gigs", "About | /about", "Price me a gig | /book"].join("\n");

/** The booking form's questions: what a function band needs to price a gig. */
const BOOKING_QUESTIONS = [
  "Your name | text | required",
  "Your email | reply email",
  "Phone | phone",
  "Type of event | choice: Wedding, Party or celebration, Corporate event, Festival, Other | required",
  "Date of the event | date | required",
  "Venue and town | text | required",
  "Number of guests | number",
  "Anything else we should know | long text",
].join("\n");

const gigType = (heading: string, text: string): ComponentSpec => ({
  type: "rich-text",
  props: { width: "content", blocks: [{ type: "heading", level: 3, text: heading }, { type: "paragraph", text }] },
});

/**
 * Book us: for function, tribute and wedding bands, whose Site is there to
 * win bookings. A "Price me a gig" button under the Artist's photo, the
 * kinds of event they play, reviews, videos and the set list, and a booking
 * Enquiry form at /book.
 */
const BOOK_US: BaseTemplate = {
  id: "book-us",
  name: "Book us",
  description: "For function, tribute and wedding bands: a Price me a gig button under the photo, the events you play, reviews, videos, the set list and a booking form. Bright and friendly.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#ffffff",
      contentBackground: "#ffffff",
      surface: "#fdf2f6",
      text: "#1c1a29",
      headingText: "#1c1a29",
      mutedText: "#4f4a63",
      primary: "#a3174f",
      onPrimary: "#ffffff",
      link: "#a3174f",
      headingFont: "poppins",
      bodyFont: "inter",
      spacing: 8,
      radius: 12,
      buttonStyle: "solid",
    },
    customCss: `/* Book us: everything points at the Price me a gig button. */
.c-header__item:last-child .c-header__link {
  padding: var(--bc-space-1) var(--bc-space-2);
  border-radius: 999px;
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  text-decoration: none;
}
.c-artist-hero {
  margin-block-end: 0;
}
.c-artist-hero__image {
  height: min(70vh, 40rem);
  max-height: none;
}
.c-artist-hero__text {
  max-width: var(--bc-content-width);
  margin: 0 auto;
  padding: var(--bc-space-4) var(--bc-space-3) 0;
  text-align: center;
}
.c-artist-hero h1 {
  font-size: clamp(2.25rem, 6vw, 4.5rem);
  line-height: 1.05;
}
.c-artist-hero__bio {
  font-size: 1.25rem;
}
/* The call to action right under the photo reads as part of the hero. */
.c-artist-hero + .c-call-to-action {
  margin-block-start: 0;
}
.c-artist-hero + .c-call-to-action .c-call-to-action__inner {
  border: 0;
  background: none;
  text-align: center;
}
.c-call-to-action__action {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: var(--bc-space-2) var(--bc-space-3);
}
.c-call-to-action__button {
  padding: var(--bc-space-2) var(--bc-space-4);
  border-radius: 999px;
  font-size: 1.125rem;
  font-weight: 700;
}
.c-section .c-columns--3 {
  padding-inline: var(--bc-space-3);
}
.c-columns--3 .c-rich-text {
  max-width: none;
  height: 100%;
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-press-quotes {
  max-width: var(--bc-content-width);
}
.c-press-quotes__items {
  grid-template-columns: repeat(auto-fit, minmax(min(18rem, 100%), 1fr));
}
.c-press-quotes__item {
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-press-quotes blockquote::before {
  content: "\\201C" / "";
  display: block;
  height: 2.25rem;
  font-family: var(--bc-font-heading);
  font-size: 4rem;
  line-height: 1;
  color: var(--bc-color-primary);
}
.c-press-quotes blockquote {
  padding: 0;
  border: 0;
  font-size: 1.125rem;
}
.c-lineup-grid__items {
  grid-template-columns: repeat(auto-fill, minmax(min(9rem, 100%), 1fr));
}
.c-enquiry-form {
  max-width: 44rem;
}
${ONE_COLUMN_CSS}`,
  },
  frame: [
    { type: "header", props: { navigation: BOOK_US_NAVIGATION } },
    { type: "page-content" },
    { type: "footer", props: { links: FOOTER_LINKS } },
  ],
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        {
          type: "call-to-action",
          props: { frame: "none", label: "Price me a gig", link: "/book", secondLabel: "Hear the set list", secondLink: "/set-list" },
        },
        {
          type: "section",
          props: { heading: "What we play for", width: "wide" },
          slots: [
            [
              {
                type: "columns",
                props: { count: "3", widths: "equal" },
                slots: [
                  [gigType("Weddings", "From the first dance to the last song of the night, with a DJ playlist between sets.")],
                  [gigType("Parties and corporate events", "Birthdays, anniversaries, Christmas parties and awards nights, with a set to fit the crowd.")],
                  [gigType("Festivals and venues", "Full shows for festivals, theatres and clubs, with our own sound and lights if you need them.")],
                ],
              },
            ],
          ],
        },
        { type: "press-quotes", props: { heading: "What our clients say", limit: 3 } },
        { type: "video-picks", props: { heading: "See us live", count: 3, moreLink: "/videos" } },
        { type: "lineup-grid", props: { heading: "Meet the band" } },
        {
          type: "call-to-action",
          props: { frame: "box", heading: "Is your date free?", text: "Tell us the date and venue and we'll come back with a price.", label: "Price me a gig", link: "/book" },
        },
      ],
    },
    {
      path: "/book",
      title: "Price me a gig",
      components: [
        titleBand("Price me a gig", "Tell us about your event and we'll send you a price and check we're free."),
        {
          type: "enquiry-form",
          props: {
            heading: "",
            formName: "Booking",
            // Kept under Enquiries until an owner adds the address to email them to.
            inboxOnly: true,
            fields: BOOKING_QUESTIONS,
            submitLabel: "Send my enquiry",
            thanks: "Thanks, we've got your enquiry. We'll email you a price soon.",
          },
        },
      ],
    },
    {
      path: "/set-list",
      title: "Set list",
      components: [
        titleBand("Set list", "A taste of what we play. Ask for a favourite when you book."),
        { type: "song-list", props: { heading: "", layout: "letters", showWriters: true, linkSongs: "with-lyrics" } },
      ],
    },
    { path: "/reviews", title: "Reviews", components: [titleBand("Reviews"), { type: "press-quotes", props: { heading: "", limit: 50 } }] },
    ...INNER_PAGES.filter((page) => page.path !== "/news" && page.path !== "/releases").map((page) =>
      page.path === "/gigs" ? { ...page, components: [titleBand("Gigs", "Our public gigs. Private bookings aren't listed."), { type: "gig-upcoming" }] } : page,
    ),
  ],
  detailLayouts: {
    ...DETAIL_LAYOUTS,
    song: { path: "/set-list/{slug}", title: "Song", components: [{ type: "song-header" }, { type: "song-notes" }, { type: "song-lyrics" }] },
  },
};

/**
 * Live film: a short muted video loops across the whole first screen (once
 * a Designer picks one on the Artist hero) with the name and a button over
 * it, like a film's opening shot; the Artist's hero photo stands in until
 * then, and for visitors who ask for less motion. Near-black with an amber
 * accent and tall condensed headings.
 */
const LIVE_FILM: BaseTemplate = {
  id: "live-film",
  name: "Live film",
  description:
    "The whole first screen is the Artist's hero photo, or a short muted video looping over it once you pick one on the Artist hero (with a Pause button; the photo stays for visitors who ask for less motion), with the name and a Tour dates button over it. Then the next show, latest release and news. Near-black with an amber accent.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#0c0a09",
      contentBackground: "#0c0a09",
      surface: "#1c1917",
      text: "#f5f5f4",
      headingText: "#fafaf9",
      mutedText: "#b8b2ad",
      primary: "#f59e0b",
      onPrimary: "#0c0a09",
      link: "#fbbf24",
      headingFont: "barlow-condensed",
      bodyFont: "inter",
      spacing: 8,
      radius: 0,
      buttonStyle: "solid",
    },
    customCss: `/* Live film: the video (or the hero photo standing in for it) fills the first screen, the name over its foot like a title card. */
.c-artist-hero {
  position: relative;
  margin-block-end: 0;
  background: #000000;
}
.c-artist-hero__image,
.c-artist-hero__media {
  height: min(88vh, 60rem);
  max-height: none;
}
.c-artist-hero__media .c-artist-hero__image {
  height: 100%;
}
${NAME_OVER_PHOTO_CSS}
.c-artist-hero:not(:has(.c-artist-hero__image)) .c-artist-hero__text {
  position: static;
}
.c-artist-hero h1 {
  font-size: clamp(3rem, 11vw, 8rem);
  font-weight: 700;
  line-height: 0.95;
  text-transform: uppercase;
  letter-spacing: 0.01em;
}
.c-artist-hero__bio {
  max-width: 36rem;
  font-size: 1.125rem;
}
.c-artist-hero__button {
  margin-block-start: var(--bc-space-3);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.c-gig-next {
  border-block-end: 1px solid var(--bc-color-surface);
  font-size: 1.125rem;
}
h1, h2 {
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
h2 {
  font-size: 2.25rem;
}
${ONE_COLUMN_CSS}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true, buttonLabel: "Tour dates", buttonLink: "/gigs" } },
        { type: "gig-next", props: { heading: "Next show" } },
        { type: "release-latest", props: { includeUpcoming: true } },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list" },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/**
 * Sidebar: the Artist's name and the navigation in a column fixed down the
 * left of wide screens, with a wide landscape photo or artwork beside it and
 * everything else below; a normal header with a Menu button on narrower ones.
 * Pale stone with deep red links and a geometric sans.
 */
const SIDEBAR: BaseTemplate = {
  id: "sidebar",
  name: "Sidebar",
  description:
    "The name and navigation stay fixed down the left on wide screens, beside a wide landscape photo or artwork, then the next gig, latest release and news. Phones get a normal menu. Pale stone with deep red links.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#fafaf7",
      contentBackground: "#fafaf7",
      surface: "#ecebe5",
      text: "#1c1917",
      headingText: "#1c1917",
      mutedText: "#57534e",
      primary: "#9f1239",
      onPrimary: "#ffffff",
      link: "#9f1239",
      headingFont: "space-grotesk",
      bodyFont: "work-sans",
      spacing: 8,
      radius: 2,
      buttonStyle: "solid",
    },
    customCss: `/* Sidebar: from 64em the header becomes a column fixed down the left, and the Page moves over beside it (not on Pages shown without the Site frame). */
@media (min-width: 64em) {
  body:has(.c-header) {
    padding-inline-start: 16rem;
  }
  .c-header {
    position: fixed;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: 10;
    width: 16rem;
    overflow-y: auto;
    border-inline-end: 1px solid var(--bc-color-text);
  }
  .c-header__inner {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: var(--bc-space-5);
    max-width: none;
    min-height: 100%;
    padding: var(--bc-space-5) var(--bc-space-4);
  }
  .c-header__nav {
    margin-inline-start: 0;
  }
  .c-header__links {
    flex-direction: column;
    justify-content: flex-start;
    gap: 0;
  }
  /* Plain links only: the shop button and the search icon keep their own looks. */
  .c-header__item:not(.c-header__item--shop, .c-header__item--search) .c-header__link {
    display: block;
    padding: var(--bc-space-1) 0 var(--bc-space-1) var(--bc-space-2);
    border-inline-start: 3px solid transparent;
    font-size: 1.125rem;
    text-decoration: none;
  }
  .c-header__item:not(.c-header__item--shop, .c-header__item--search) .c-header__link:hover {
    text-decoration: underline;
  }
  .c-header__item:not(.c-header__item--shop, .c-header__item--search) .c-header__link[aria-current="page"] {
    border-inline-start-color: var(--bc-color-primary);
    color: var(--bc-color-text);
  }
}
.c-header__name {
  font-size: 1.5rem;
  line-height: 1.1;
  letter-spacing: -0.01em;
}
/* The hero: a wide landscape picture, with the name under it like a caption. */
.c-artist-hero {
  margin-block-end: var(--bc-space-5);
}
.c-artist-hero__image {
  aspect-ratio: 16 / 9;
  height: auto;
  max-height: 80vh;
}
.c-artist-hero__text {
  margin-block-start: var(--bc-space-4);
}
.c-artist-hero h1 {
  font-size: clamp(2.25rem, 6vw, 4.5rem);
  line-height: 1;
  letter-spacing: -0.02em;
}
.c-artist-hero__bio {
  max-width: 40rem;
  color: var(--bc-color-muted-text);
  font-size: 1.125rem;
}
h1, h2 {
  letter-spacing: -0.01em;
}
${ONE_COLUMN_CSS}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "gig-next" },
        { type: "release-latest", props: { includeUpcoming: true } },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list" },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/**
 * Tour poster: a gig poster. The name huge and stacked in tall condensed
 * capitals over a black and white photo, the tour dates straight after in
 * big type, then the latest release and news. Paper, black ink and poster red.
 */
const TOUR_POSTER: BaseTemplate = {
  id: "tour-poster",
  name: "Tour poster",
  description: "Like a gig poster: the name huge in tall capitals over a black and white photo, then the tour dates in big type, the latest release and news. Paper colours, black ink and red.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#f2ead8",
      contentBackground: "#f2ead8",
      surface: "#e7dcc3",
      text: "#141414",
      headingText: "#141414",
      mutedText: "#4a4336",
      primary: "#c0261b",
      onPrimary: "#ffffff",
      link: "#a11f16",
      headingFont: "anton",
      bodyFont: "archivo",
      spacing: 8,
      radius: 0,
      buttonStyle: "solid",
      headingCase: "uppercase",
      headingWeight: "regular",
    },
    customCss: `/* Tour poster: a black header band, the name stacked huge, then the dates as the poster's list. */
.c-header {
  background: var(--bc-color-text);
  color: var(--bc-color-background);
}
.c-header a,
.c-header__toggle {
  color: inherit;
}
/* The full-screen phone menu stays black, so its paper-coloured links still show. */
.c-header__nav--full-screen [aria-expanded="true"] + .c-header__links {
  background: var(--bc-color-text);
}
/* Focus rings in the paper colour on the black bands (the link red would be too dark). */
.c-header :focus-visible,
.c-footer :focus-visible {
  outline-color: currentColor;
}
.c-header__link {
  font-family: var(--bc-font-heading);
  font-size: 1.125rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.c-artist-hero {
  margin-block-end: 0;
  background: var(--bc-color-text);
  color: var(--bc-color-background);
  text-align: center;
}
.c-artist-hero__image {
  height: min(60vh, 38rem);
  max-height: none;
  filter: grayscale(1) contrast(1.15);
}
.c-artist-hero__text {
  max-width: var(--bc-content-width);
  margin: 0 auto;
  padding: var(--bc-space-4) var(--bc-space-3) var(--bc-space-5);
  --bc-heading-ink: currentColor;
}
.c-artist-hero h1 {
  font-size: clamp(3.5rem, 15vw, 11rem);
  line-height: 0.9;
  letter-spacing: 0.01em;
  overflow-wrap: anywhere;
}
.c-artist-hero__bio {
  max-width: 40rem;
  margin-inline: auto;
  font-size: 1.125rem;
}
${ONE_COLUMN_CSS}
/* The dates: one big line each, ruled off like a poster's list. */
.c-gig-upcoming {
  margin-inline: auto;
  padding-inline: var(--bc-space-3);
}
.c-gig-upcoming__heading {
  font-size: clamp(2.5rem, 7vw, 4.5rem);
  line-height: 1;
}
.c-gig-upcoming__item {
  border-block-end: 3px solid var(--bc-color-text);
}
.c-gig-upcoming__item:first-child {
  border-block-start: 3px solid var(--bc-color-text);
}
.c-gig-upcoming__line {
  font-family: var(--bc-font-heading);
  font-size: clamp(1.375rem, 3.2vw, 2.25rem);
  line-height: 1.15;
  text-transform: uppercase;
}
/* The link red, which stays readable on the surface colour too. */
.c-gig-upcoming__date {
  color: var(--bc-color-link);
}
.c-gig-next {
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  --bc-heading-ink: currentColor;
}
.c-gig-next a {
  color: inherit;
}
h2 {
  font-size: clamp(2rem, 5vw, 3rem);
  line-height: 1;
}
h3 {
  font-size: 1.5rem;
  line-height: 1.1;
}
.c-release-latest__title {
  font-size: clamp(2rem, 5vw, 3.25rem);
  line-height: 1;
}
/* Each inner Page's title as big as a poster's headline, above its own headings. */
.c-hero-banner__heading {
  font-size: clamp(3.5rem, 11vw, 7rem);
  line-height: 0.95;
}
.c-footer {
  background: var(--bc-color-text);
  color: var(--bc-color-background);
}
.c-footer a,
.c-footer__text {
  color: inherit;
}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: false } },
        { type: "gig-upcoming", props: { heading: "Tour dates", limit: 12, layout: "line", moreLink: "/gigs", moreLabel: "All gigs" } },
        { type: "release-latest", props: { heading: "Out now", includeUpcoming: true } },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list", props: { heading: "Never miss a show", intro: "Tour dates and tickets first, straight to your inbox." } },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/**
 * Bold brand: the Artist's logo big in the header and flat blocks of strong
 * colour, like a brand's own site: the release in a blue block, gigs in a
 * yellow one, then news and a blue sign-up block.
 */
const BOLD_BRAND: BaseTemplate = {
  id: "bold-brand",
  name: "Bold brand",
  description: "The logo big at the top, then flat blocks of strong colour: the latest release in electric blue, gigs on yellow, news, and a sign-up block. Chunky grotesque headings.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#ffffff",
      contentBackground: "#ffffff",
      surface: "#ffd93d",
      text: "#111111",
      headingText: "#111111",
      mutedText: "#4b4b4b",
      primary: "#2b2bd9",
      onPrimary: "#ffffff",
      link: "#2323b8",
      headingFont: "space-grotesk",
      bodyFont: "dm-sans",
      spacing: 8,
      radius: 16,
      buttonStyle: "solid",
    },
    customCss: `/* Bold brand: the logo is the star of the header, and each part of the home Page is a flat block of colour. */
.c-header {
  background: var(--bc-color-background);
}
.c-header__inner {
  padding-block: var(--bc-space-3);
}
.c-header__logo {
  max-height: clamp(3.5rem, 9vw, 6rem);
  height: auto;
}
.c-header__name {
  font-size: clamp(1.75rem, 5vw, 3rem);
  letter-spacing: -0.03em;
  line-height: 1;
}
.c-header__link {
  font-weight: 700;
  text-decoration: none;
}
.c-header__link[aria-current] {
  text-decoration: underline;
  text-decoration-thickness: 3px;
  text-underline-offset: 6px;
}
h1, h2, h3 {
  letter-spacing: -0.03em;
  line-height: 1.05;
}
h2 {
  font-size: clamp(2rem, 5vw, 3.25rem);
}
.c-artist-hero {
  margin-block-end: 0;
}
.c-artist-hero__image {
  height: min(64vh, 40rem);
  max-height: none;
}
.c-artist-hero__text {
  max-width: var(--bc-content-width);
  margin: 0 auto;
  padding: var(--bc-space-5) var(--bc-space-3);
}
.c-artist-hero h1 {
  font-size: clamp(3rem, 11vw, 8rem);
  letter-spacing: -0.05em;
  line-height: 0.9;
  overflow-wrap: anywhere;
}
.c-artist-hero__bio {
  max-width: 40rem;
  font-size: 1.25rem;
}
${ONE_COLUMN_CSS}
/* The colour blocks: each Section fills the width, its contents in the content column. */
.c-section {
  padding-block: var(--bc-space-6);
}
.c-section__heading,
.c-hero-banner__heading {
  font-size: clamp(2.5rem, 7vw, 4.5rem);
}
.c-section .c-release-latest,
.c-section .c-gig-next,
.c-section .c-gig-upcoming,
.c-section .c-mailing-list {
  background: none;
  color: inherit;
}
/* Buttons in the blue blocks turn white, so they still stand out from it. */
.c-section--primary {
  --bc-color-muted-text: var(--bc-color-on-primary);
  --bc-button-background: var(--bc-color-on-primary);
  --bc-button-text: var(--bc-color-primary);
  --bc-button-border: var(--bc-color-on-primary);
}
.c-section--primary .c-release-latest__button {
  color: var(--bc-color-primary);
}
/* Focus rings in white on the blue blocks and black footer (the link blue would vanish). */
.c-section--primary :focus-visible,
.c-footer :focus-visible {
  outline-color: currentColor;
}
.c-release-latest__artwork {
  border-radius: var(--bc-radius);
}
.c-release-latest__title {
  font-size: clamp(2.25rem, 6vw, 4rem);
  line-height: 1;
}
.c-footer {
  background: var(--bc-color-text);
  color: #ffffff;
}
.c-footer a,
.c-footer__text {
  color: inherit;
}`,
  },
  frame: FRAME,
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "section", props: { background: "primary", width: "wide" }, slots: [[{ type: "release-latest", props: { heading: "New music", includeUpcoming: true } }]] },
        { type: "section", props: { heading: "Live", background: "surface", width: "wide" }, slots: [[{ type: "gig-upcoming", props: { heading: "", limit: 6, layout: "line", moreLink: "/gigs", moreLabel: "All gigs" } }]] },
        { type: "news-latest", props: { moreLink: "/news" } },
        { type: "mailing-list", props: { heading: "Join the list", intro: "New music, shows and news, first." } },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/**
 * Minimal editorial: a magazine page. Lots of white space, serif type, the
 * Artist's name as a centred wordmark over centred navigation, and the news
 * leading the home Page, then gigs and the latest release in quiet lists.
 */
const MINIMAL_EDITORIAL: BaseTemplate = {
  id: "minimal-editorial",
  name: "Minimal editorial",
  description: "Like a magazine: lots of white space, serif type and the name as a centred wordmark. The news leads, then gigs and the latest release in quiet lists. Black and white.",
  theme: {
    tokens: {
      ...DEFAULT_TOKENS,
      background: "#ffffff",
      contentBackground: "#ffffff",
      surface: "#f5f4f0",
      text: "#1a1a1a",
      headingText: "#1a1a1a",
      mutedText: "#5c5c5c",
      primary: "#1a1a1a",
      onPrimary: "#ffffff",
      link: "#1a1a1a",
      headingFont: "playfair-display",
      bodyFont: "lora",
      spacing: 8,
      radius: 0,
      buttonStyle: "outline",
      headingWeight: "regular",
      contentWidth: 1040,
    },
    customCss: `/* Minimal editorial: a centred wordmark masthead, hairline rules and room to breathe. */
.c-header {
  border-block-end: 1px solid var(--bc-color-text);
  background: var(--bc-color-background);
}
.c-header__inner {
  flex-direction: column;
  justify-content: center;
  padding-block: var(--bc-space-5) var(--bc-space-2);
  text-align: center;
}
.c-header__name {
  font-size: clamp(2.25rem, 7vw, 4.5rem);
  font-weight: 400;
  letter-spacing: 0.02em;
  line-height: 1;
}
.c-header__nav {
  margin-inline: auto;
}
.c-header__links {
  justify-content: center;
}
.c-header__link {
  font-size: 0.875rem;
  text-transform: uppercase;
  letter-spacing: 0.14em;
  text-decoration: none;
}
.c-header__link[aria-current],
.c-header__link:hover {
  text-decoration: underline;
  text-underline-offset: 6px;
}
h1, h2 {
  letter-spacing: 0.01em;
}
h2 {
  font-size: clamp(1.75rem, 4vw, 2.5rem);
}
/* The home Page opens with the photo and short bio, set in the column like a magazine's lead picture.
   The masthead already shows the name, so the Page's main heading is there for screen readers only. */
.c-artist-hero {
  width: calc(100% - 2 * var(--bc-space-3));
  max-width: calc(var(--bc-content-width) - 2 * var(--bc-space-3));
  margin: var(--bc-space-5) auto 0;
}
.c-artist-hero__image {
  aspect-ratio: 16 / 9;
  height: auto;
  max-height: none;
  object-fit: cover;
}
.c-artist-hero__text {
  max-width: 40rem;
  margin: var(--bc-space-3) auto 0;
  padding: 0;
  text-align: center;
}
.c-artist-hero h1 {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.c-artist-hero__bio {
  font-size: 1.25rem;
  font-style: italic;
}
${ONE_COLUMN_CSS}
.c-hero-banner__heading {
  font-size: clamp(2.5rem, 6vw, 3.75rem);
}
/* Each part of the home Page set apart by white space and a hairline rule. */
.c-news-latest,
.c-gig-upcoming,
.c-release-latest,
.c-mailing-list {
  margin-block: var(--bc-space-6);
}
/* The rules line up with the text: each part sits in the content column, less its side space. */
.c-gig-upcoming,
.c-release-latest,
.c-mailing-list {
  width: calc(100% - 2 * var(--bc-space-3));
  max-width: calc(var(--bc-content-width) - 2 * var(--bc-space-3));
  margin-inline: auto;
  padding-inline: 0;
  border-block-start: 1px solid var(--bc-color-text);
  padding-block-start: var(--bc-space-4);
}
.c-news-latest__heading,
.c-gig-upcoming__heading,
.c-mailing-list__heading,
.c-release-latest__heading {
  font-size: 0.875rem;
  font-family: var(--bc-font-body);
  text-transform: uppercase;
  letter-spacing: 0.14em;
}
/* Posts sit on the white page, not in boxes. */
.c-news-latest__item {
  border: 0;
  padding: 0;
  background: none;
}
.c-news-latest__title {
  font-size: 1.5rem;
  line-height: 1.2;
}
.c-news-latest__date {
  font-size: 0.875rem;
  text-transform: uppercase;
  letter-spacing: 0.1em;
}
.c-release-latest {
  background: none;
}
.c-release-latest__title {
  font-size: clamp(1.75rem, 4vw, 2.5rem);
}
.c-footer {
  border-block-start: 1px solid var(--bc-color-text);
  background: none;
  text-align: center;
}`,
  },
  frame: [{ type: "header", props: { navigation: NAVIGATION, showLogo: false } }, { type: "page-content" }, { type: "footer", props: { links: FOOTER_LINKS } }],
  pages: [
    {
      path: "/",
      title: "Home",
      components: [
        { type: "artist-hero", props: { showName: true, showShortBio: true } },
        { type: "news-latest", props: { heading: "News", count: 4, layout: "boxes", moreLink: "/news", showAuthor: true } },
        { type: "gig-upcoming", props: { heading: "Live", limit: 5, layout: "line", moreLink: "/gigs", moreLabel: "All gigs" } },
        { type: "release-latest", props: { heading: "Latest release", includeUpcoming: true } },
        { type: "mailing-list", props: { heading: "The newsletter", intro: "Occasional letters with news, music and dates." } },
      ],
    },
    ...INNER_PAGES,
  ],
  detailLayouts: DETAIL_LAYOUTS,
};

/** Every Base template, in the order owners see them. */
export const BASE_TEMPLATES: readonly BaseTemplate[] = [PHOTO_HERO, RELEASE_SPOTLIGHT, DARK_STAGE, TOUR_POSTER, BOLD_BRAND, MINIMAL_EDITORIAL, HERITAGE, BOOK_US, LIVE_FILM, SIDEBAR];

/** The template with this id, or null for "blank" or an unknown id. */
export function findBaseTemplate(id: string) {
  return BASE_TEMPLATES.find((template) => template.id === id) ?? null;
}

/** What an owner chose when adding a Site: a template, null for blank (or no choice), or "unknown". */
export function templateChoice(raw: string | undefined): BaseTemplate | null | "unknown" {
  const id = raw?.trim() ?? "";
  if (id === "" || id === BLANK_CHOICE.id) return null;
  return findBaseTemplate(id) ?? "unknown";
}
