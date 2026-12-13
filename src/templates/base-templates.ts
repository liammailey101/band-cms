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
.c-artist-hero__text {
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
}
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
export const BASE_TEMPLATES: readonly BaseTemplate[] = [PHOTO_HERO, RELEASE_SPOTLIGHT, DARK_STAGE, TOUR_POSTER, BOLD_BRAND, MINIMAL_EDITORIAL];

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
