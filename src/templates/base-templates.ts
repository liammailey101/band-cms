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
    "A short, muted video loops across the whole first screen with the Artist's name and a Tour dates button over it (with a Pause button, and the hero photo for visitors who ask for less motion). Then the next show, latest release and news. Near-black with an amber accent.",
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
.c-artist-hero__media:not(:has(.c-artist-hero__image)) .c-artist-hero__video {
  height: 100%;
  max-height: none;
}
.c-artist-hero__text {
  position: absolute;
  inset-inline: 0;
  inset-block-end: 0;
  max-width: none;
  margin: 0;
  padding: var(--bc-space-6) max(var(--bc-space-3), calc((100% - var(--bc-content-width)) / 2 + var(--bc-space-3))) var(--bc-space-5);
  /* At least 75% black behind every line of text (WCAG 1.4.3 over any frame), fading out only above it. */
  background: linear-gradient(to top, rgb(0 0 0 / 0.85), rgb(0 0 0 / 0.75) calc(100% - var(--bc-space-6)), rgb(0 0 0 / 0));
  color: #ffffff;
  --bc-heading-ink: currentColor;
}
.c-artist-hero:not(:has(.c-artist-hero__image, .c-artist-hero__media)) .c-artist-hero__text {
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

/** Every Base template, in the order owners see them. Release 3 adds seven more. */
export const BASE_TEMPLATES: readonly BaseTemplate[] = [PHOTO_HERO, RELEASE_SPOTLIGHT, DARK_STAGE, LIVE_FILM];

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
