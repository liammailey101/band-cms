import type { ContentType } from "../db/schema";
import type { ComponentSpec } from "../wireframes/component-specs";
import type { SiteTheme } from "../themes/themes";
import { styleExampleTheme } from "../ai/style-examples";

/**
 * Base templates (CONTEXT.md): ready-made Pages, Detail layouts, a Site frame
 * and a Theme that a new Site starts from. They are built only from library
 * Components with ordinary settings, so everything a template makes is an
 * editable copy, with no link back to the template. Each one is checked by
 * base-templates.test.ts against the Component library and Theme rules.
 */

export { componentsOf, type ComponentSpec } from "../wireframes/component-specs";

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
  theme: styleExampleTheme("photo-hero"),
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
  theme: styleExampleTheme("release-spotlight"),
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
  theme: styleExampleTheme("dark-stage"),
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
  theme: styleExampleTheme("heritage"),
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
  theme: styleExampleTheme("book-us"),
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
  theme: styleExampleTheme("live-film"),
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
  theme: styleExampleTheme("sidebar"),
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
  theme: styleExampleTheme("tour-poster"),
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
  theme: styleExampleTheme("bold-brand"),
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
  theme: styleExampleTheme("minimal-editorial"),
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
