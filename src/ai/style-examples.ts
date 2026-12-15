import type { SiteTheme } from "../themes/themes";
import { DEFAULT_TOKENS, type ThemeTokens } from "../themes/tokens";

/**
 * Style examples (ADR 0014): the looks of the ten styled Base templates the
 * first AI site creator offered, kept as hidden examples of finished CSS for
 * the creator to study when it writes a Site's look. Customers never pick
 * one: every Site starts from Wireframes and gets its whole look as custom
 * CSS (ADR 0011). Each was written against the published class names
 * (docs/site-css.md), so it shows how far CSS alone takes a Site.
 */

export type StyleExample = {
  id: string;
  name: string;
  /** What the look is, in a sentence. */
  description: string;
  /** The Theme tokens it set, where they differ from the defaults. */
  tokens: Partial<ThemeTokens>;
  customCss: string;
};

export const STYLE_EXAMPLES: readonly StyleExample[] = [
  {
    id: "photo-hero",
    name: "Photo hero",
    description: "A full-width photo of the Artist with its name over it, then the next gig, latest release and news. Light, with bold condensed headings.",
    tokens: {
      "surface": "#f4f4f5",
      "text": "#18181b",
      "headingText": "#18181b",
      "mutedText": "#52525b",
      "primary": "#c2410c",
      "link": "#9a3412",
      "headingFont": "oswald",
      "bodyFont": "inter",
      "radius": 2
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}
h1, h2 {
  text-transform: uppercase;
  letter-spacing: 0.02em;
}`,
  },
  {
    id: "release-spotlight",
    name: "Release spotlight",
    description: "The newest or next Release leads, with big artwork and a Listen button (Pre-save before release day), then gigs and news. Warm, with serif headings.",
    tokens: {
      "background": "#fbf8f3",
      "contentBackground": "#fbf8f3",
      "surface": "#f1ebe1",
      "text": "#1f1b16",
      "headingText": "#1f1b16",
      "mutedText": "#5c5348",
      "primary": "#0f5f58",
      "link": "#0f5f58",
      "headingFont": "dm-serif-display",
      "bodyFont": "lora",
      "radius": 4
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}`,
  },
  {
    id: "dark-stage",
    name: "Dark stage",
    description: "Dark and loud, built round the live show: the next gig and tour dates lead, then the latest release and news. Black with a hot pink accent and tall condensed headings.",
    tokens: {
      "background": "#0b0b0d",
      "contentBackground": "#0b0b0d",
      "surface": "#18181c",
      "text": "#f5f5f4",
      "headingText": "#f5f5f4",
      "mutedText": "#b4b4b8",
      "primary": "#e11d74",
      "link": "#ff7ab6",
      "headingFont": "bebas-neue",
      "bodyFont": "inter",
      "radius": 0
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}`,
  },
  {
    id: "tour-poster",
    name: "Tour poster",
    description: "Like a gig poster: the name huge in tall capitals over a black and white photo, then the tour dates in big type, the latest release and news. Paper colours, black ink and red.",
    tokens: {
      "background": "#f2ead8",
      "contentBackground": "#f2ead8",
      "surface": "#e7dcc3",
      "text": "#141414",
      "headingText": "#141414",
      "mutedText": "#4a4336",
      "primary": "#c0261b",
      "link": "#a11f16",
      "headingFont": "anton",
      "bodyFont": "archivo",
      "radius": 0,
      "headingCase": "uppercase",
      "headingWeight": "regular"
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}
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
  {
    id: "bold-brand",
    name: "Bold brand",
    description: "The logo big at the top, then flat blocks of strong colour: the latest release in electric blue, gigs on yellow, news, and a sign-up block. Chunky grotesque headings.",
    tokens: {
      "surface": "#ffd93d",
      "text": "#111111",
      "headingText": "#111111",
      "mutedText": "#4b4b4b",
      "primary": "#2b2bd9",
      "link": "#2323b8",
      "headingFont": "space-grotesk",
      "bodyFont": "dm-sans",
      "radius": 16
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}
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
  {
    id: "minimal-editorial",
    name: "Minimal editorial",
    description: "Like a magazine: lots of white space, serif type and the name as a centred wordmark. The news leads, then gigs and the latest release in quiet lists. Black and white.",
    tokens: {
      "surface": "#f5f4f0",
      "text": "#1a1a1a",
      "headingText": "#1a1a1a",
      "mutedText": "#5c5c5c",
      "primary": "#1a1a1a",
      "link": "#1a1a1a",
      "headingFont": "playfair-display",
      "bodyFont": "lora",
      "radius": 0,
      "buttonStyle": "outline",
      "headingWeight": "regular",
      "contentWidth": 1040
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}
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
  {
    id: "heritage",
    name: "Heritage",
    description: "For folk, roots and trad acts: cream paper, an ornate letterpress serif and framed portraits, with the gigs coming up, the latest record and what the press say.",
    tokens: {
      "background": "#efe4cc",
      "contentBackground": "#f5edda",
      "surface": "#ebdfc3",
      "text": "#2b2116",
      "headingText": "#3a2416",
      "mutedText": "#5b4a36",
      "primary": "#6e2a1c",
      "onPrimary": "#fbf5e6",
      "link": "#7a2e1d",
      "headingFont": "playfair-display",
      "bodyFont": "libre-baskerville",
      "radius": 0,
      "buttonStyle": "outline"
    },
    customCss: `/* Heritage: cream paper, letterpress headings and framed portraits. */
.c-page-content,
.c-header,
.c-footer {
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='240' height='240'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.75' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.42 0 0 0 0 0.32 0 0 0 0 0.18 0 0 0 0.09 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E");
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}
.c-hero-banner--medium {
  background: transparent;
}`,
  },
  {
    id: "book-us",
    name: "Book us",
    description: "For function, tribute and wedding bands: a Price me a gig button under the photo, the events you play, reviews, videos, the set list and a booking form. Bright and friendly.",
    tokens: {
      "surface": "#fdf2f6",
      "text": "#1c1a29",
      "headingText": "#1c1a29",
      "mutedText": "#4f4a63",
      "primary": "#a3174f",
      "link": "#a3174f",
      "headingFont": "poppins",
      "bodyFont": "inter",
      "radius": 12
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}`,
  },
  {
    id: "live-film",
    name: "Live film",
    description: "The whole first screen is the Artist's hero photo, or a short muted video looping over it once you pick one on the Artist hero (with a Pause button; the photo stays for visitors who ask for less motion), with the name and a Tour dates button over it. Then the next show, latest release and news. Near-black with an amber accent.",
    tokens: {
      "background": "#0c0a09",
      "contentBackground": "#0c0a09",
      "surface": "#1c1917",
      "text": "#f5f5f4",
      "headingText": "#fafaf9",
      "mutedText": "#b8b2ad",
      "primary": "#f59e0b",
      "onPrimary": "#0c0a09",
      "link": "#fbbf24",
      "headingFont": "barlow-condensed",
      "bodyFont": "inter",
      "radius": 0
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}`,
  },
  {
    id: "sidebar",
    name: "Sidebar",
    description: "The name and navigation stay fixed down the left on wide screens, beside a wide landscape photo or artwork, then the next gig, latest release and news. Phones get a normal menu. Pale stone with deep red links.",
    tokens: {
      "background": "#fafaf7",
      "contentBackground": "#fafaf7",
      "surface": "#ecebe5",
      "primary": "#9f1239",
      "link": "#9f1239",
      "headingFont": "space-grotesk",
      "bodyFont": "work-sans",
      "radius": 2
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
/* Everything lines up in one content-width column (a Theme token), as the header and news do. */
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
}`,
  },
];

export function findStyleExample(id: string) {
  return STYLE_EXAMPLES.find((example) => example.id === id) ?? null;
}

/** A style example as a Site Theme: its tokens over the defaults, and its CSS. */
export function styleExampleTheme(id: string): SiteTheme {
  const example = findStyleExample(id);
  if (!example) throw new Error(`Unknown style example "${id}"`);
  return { tokens: { ...DEFAULT_TOKENS, ...example.tokens }, customCss: example.customCss };
}
