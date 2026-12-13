import { Fragment, useId, type CSSProperties } from "react";
import { z } from "zod";
import type { ArtistLink } from "../db/schema";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";
import { defineComponent } from "./definition";
import { parseEmbed } from "./embeds";
import { focusStyle, type MediaLookup } from "./media";
import { linkTarget } from "./site-links";
import { artistLinks, SocialIconList } from "./site-chrome";
import { featuredNewsPost, type ListedPost } from "./news";
import { leaveOutTagsField, leaveOutTagsSchema } from "./list-filter";
import { formatSiteDate, isoSiteDate } from "../content/dates";

/** General media Components: hero banner, button and embedded player. */

const optionalLink = z
  .string()
  .trim()
  .refine((text) => text === "" || linkTarget(text) !== null, "Use an address on this Site or a full https:// address.");
const linkHint = "An address on this Site such as /tour, or a full https:// address such as your existing online shop.";

/* ---------- Hero banner ---------- */

const heroSchema = z.object({
  image: z.union([z.uuid(), z.literal("")]),
  heading: z.string().trim().max(200),
  headingLevel: z.enum(["1", "2", "none"]),
  hideHeading: z.boolean().default(false),
  text: z.string().trim().max(500),
  buttonLabel: z.string().trim().max(60),
  buttonLink: optionalLink,
  height: z.enum(["short", "medium", "tall", "photo"]),
  effect: z.enum(["none", "vhs"]).default("none"),
  fade: z.boolean().default(false),
  showSocial: z.boolean().default(false),
  featureNews: z.boolean().default(false),
  featuredPost: z.union([z.uuid(), z.literal("")]).default(""),
  featuredLeaveOut: leaveOutTagsSchema,
});
type HeroProps = z.infer<typeof heroSchema>;
/** The Artist's social links, when the banner shows them; and the News post it leads with, when it does. */
type HeroData = { links: ArtistLink[]; featured: ListedPost | null };

/**
 * The News post over the bottom of the picture: its date, title (linking to
 * it) and summary, outlined so they read on any photo. Tablets and wider
 * only: on phones a news strip set to leave it out shows it first instead.
 */
function FeaturedNews({ post }: { post: ListedPost }) {
  return (
    <div className="c-hero-banner__featured-row">
      <article className="c-hero-banner__featured">
        <p className="c-hero-banner__featured-date">
          <time dateTime={isoSiteDate(post.publishedAt)}>{formatSiteDate(post.publishedAt, "short")}</time>
        </p>
        <h2 className="c-hero-banner__featured-title">{post.href ? <a href={post.href}>{post.title}</a> : post.title}</h2>
        {post.summary ? <p className="c-hero-banner__featured-summary">{post.summary}</p> : null}
      </article>
    </div>
  );
}

/** Tape noise: SVG turbulence, as fine grain (noise) or coarse snow, drawn twice the banner's size so moving it shows fresh grain. */
function NoiseLayer({ id, className, frequency }: { id: string; className: string; frequency: number }) {
  return (
    <svg className={className} focusable="false">
      <filter id={id}>
        <feTurbulence type="fractalNoise" baseFrequency={frequency} numOctaves={3} stitchTiles="stitch" />
        <feColorMatrix type="saturate" values="0" />
      </filter>
      <rect width="100%" height="100%" filter={`url(#${id})`} />
    </svg>
  );
}

/**
 * One colour fringe: red moved right and blue left by `shift` (a share of
 * the picture's width, so it looks the same at every screen size), green in place.
 */
function FringeFilter({ id, shift }: { id: string; shift: number }) {
  return (
    <filter id={id} x="0" y="0" width="1" height="1" primitiveUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
      <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
      <feOffset in="red" dx={shift} result="redShifted" />
      <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
      <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
      <feOffset in="blue" dx={-shift} result="blueShifted" />
      <feBlend in="redShifted" in2="green" mode="screen" result="redGreen" />
      <feBlend in="redGreen" in2="blueShifted" mode="screen" />
    </filter>
  );
}

const NO_DATA: HeroData = { links: [], featured: null };

/** How many strips of the picture tear sideways in a jolt. */
const TEARS = 6;

/**
 * The VHS effect's layers over the picture, all decorative and made of CSS
 * and SVG only (no script): tape snow that clears as it "tunes in", noise,
 * scanlines, and strips of the picture that tear sideways in two jolts. The
 * colour fringe is an SVG filter the picture itself uses. Everything that
 * moves stops within 5 seconds (WCAG 2.2.2), leaving the fringe and scanlines.
 */
function VhsLayers({ id, src }: { id: string; src: { src: string; srcSet?: string; focus?: string | null; width: number | null; height: number | null } }) {
  return (
    <div className="c-hero-banner__vhs" aria-hidden="true">
      <svg className="c-hero-banner__vhs-filters" width="0" height="0" focusable="false">
        <FringeFilter id={`${id}-fringe`} shift={0.0013} />
        <FringeFilter id={`${id}-jolt`} shift={0.0055} />
      </svg>
      {Array.from({ length: TEARS }, (_, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} className={`c-hero-banner__tear c-hero-banner__tear--${i + 1}`} src={src.src} srcSet={src.srcSet} style={focusStyle(src)} sizes="100vw" alt="" width={src.width ?? undefined} height={src.height ?? undefined} decoding="async" />
      ))}
      <div className="c-hero-banner__scanlines" />
      <NoiseLayer id={`${id}-noise`} className="c-hero-banner__noise" frequency={0.85} />
      <NoiseLayer id={`${id}-snow`} className="c-hero-banner__snow" frequency={0.5} />
    </div>
  );
}

/**
 * A big picture across the Page with a heading, a line of text and a button
 * laid over it; optionally the picture's own shape (never cropped), a VHS
 * effect, a fade into the Page below, and the Artist's social icons down its
 * right edge.
 */
export function HeroBanner({ image, heading, headingLevel, hideHeading, text, buttonLabel, buttonLink, height, effect, fade, showSocial, media, data = NO_DATA }: HeroProps & {
  media: MediaLookup;
  data?: HeroData;
}) {
  // Stable between renders, and unique on the Page, so two banners' filters stay apart.
  const id = useId();
  const found = media(image);
  const picture = found?.kind === "image" ? found : null;
  const target = buttonLabel && buttonLink ? linkTarget(buttonLink) : null;
  if (!picture && !heading && !text && !data.featured) return null;
  const Heading = headingLevel === "1" ? "h1" : headingLevel === "2" ? "h2" : "p";
  const hasVhs = effect === "vhs" && picture !== null;
  const shownHeading = hideHeading ? "" : heading;
  const classes = ["c-hero-banner", `c-hero-banner--${height}`, hasVhs ? "c-hero-banner--vhs" : "", fade ? "c-hero-banner--fade" : ""].filter(Boolean).join(" ");
  const filters = hasVhs ? ({ "--c-hero-banner-fringe": `url(#${id}-fringe)`, "--c-hero-banner-jolt": `url(#${id}-jolt)` } as CSSProperties) : undefined;
  return (
    <section className={classes} style={filters}>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="c-hero-banner__image"
          src={picture.src}
          style={focusStyle(picture)}
          srcSet={picture.srcSet}
          sizes="100vw"
          alt={picture.alt ?? ""}
          width={picture.width ?? undefined}
          height={picture.height ?? undefined}
          // The first thing on the Page, so fetched ahead of everything else (#151).
          fetchPriority="high"
        />
      ) : null}
      {hasVhs ? <VhsLayers id={id} src={picture} /> : null}
      {fade ? <div className="c-hero-banner__fade" aria-hidden="true" /> : null}
      {heading && hideHeading ? <Heading className="bc-visually-hidden">{heading}</Heading> : null}
      {shownHeading || text || target ? (
        <div className="c-hero-banner__panel">
          {shownHeading ? <Heading className="c-hero-banner__heading">{shownHeading}</Heading> : null}
          {text ? <p className="c-hero-banner__text">{text}</p> : null}
          {target ? (
            <a href={target.href} className="bc-button c-hero-banner__button">
              {buttonLabel}
            </a>
          ) : null}
        </div>
      ) : null}
      {data.featured ? <FeaturedNews post={data.featured} /> : null}
      {showSocial && data.links.length > 0 ? (
        <div className="c-hero-banner__social">
          <SocialIconList links={data.links} label="Follow us" block="c-hero-banner__icons" newTab />
        </div>
      ) : null}
    </section>
  );
}

export const heroBannerComponent = defineComponent<HeroProps, HeroData>({
  type: "hero-banner",
  name: "Hero banner",
  description: "A big picture across the Page, with a heading, a line of text and a button over it; can keep the picture's own shape, add a VHS effect, fade into the Page and show social icons.",
  schema: heroSchema,
  defaults: { image: "", heading: "", headingLevel: "1", hideHeading: false, text: "", buttonLabel: "", buttonLink: "", height: "medium", effect: "none", fade: false, showSocial: false, featureNews: false, featuredPost: "", featuredLeaveOut: "" },
  fields: [
    { name: "image", label: "Image", kind: "media", accept: "image", hint: "Its alt text comes from the media library." },
    { name: "heading", label: "Heading", kind: "text" },
    {
      name: "headingLevel",
      label: "Heading level",
      kind: "select",
      options: [
        { value: "1", label: "Main heading of the Page" },
        { value: "2", label: "Section heading" },
        { value: "none", label: "Not a heading (a label, such as the section's name over an item's own page)" },
      ],
      hint: "Each Page should have one main heading.",
    },
    { name: "hideHeading", label: "Hide the heading on screen", kind: "checkbox", hint: "Screen readers still read it, so the Page keeps its main heading." },
    { name: "text", label: "Text", kind: "text", hint: "Optional. One or two lines." },
    { name: "buttonLabel", label: "Button label", kind: "text", hint: "Optional, such as Listen now or Shop." },
    { name: "buttonLink", label: "Button address", kind: "text", hint: linkHint },
    {
      name: "height",
      label: "Height",
      kind: "select",
      options: [
        { value: "short", label: "Short: a strip across the top of a Page" },
        { value: "medium", label: "Medium" },
        { value: "tall", label: "Tall" },
        { value: "photo", label: "The picture's own shape: never cropped, at every screen size" },
      ],
    },
    {
      name: "effect",
      label: "Effect",
      kind: "select",
      options: [
        { value: "none", label: "None" },
        { value: "vhs", label: "VHS tape: tunes in with snow, jolts twice, then settles with scanlines and a colour fringe" },
      ],
      hint: "The movement stops within 5 seconds. Visitors who ask their device for less motion see the picture still.",
    },
    { name: "fade", label: "Fade the bottom of the picture into the Page", kind: "checkbox" },
    { name: "showSocial", label: "Show the Artist's social icons down the right edge", kind: "checkbox", hint: "The social links from the Artist's profile. They open in a new tab." },
    {
      name: "featureNews",
      label: "Feature a News post over the bottom of the picture",
      kind: "checkbox",
      hint: "Its date, title and summary, on tablets and wider. Set a news strip on this Page to leave it out, and phones show it there first.",
    },
    { name: "featuredPost", label: "News post to featured with", kind: "content", contentType: "news", emptyLabel: "The latest News post" },
    { ...leaveOutTagsField("posts"), name: "featuredLeaveOut", label: "When featuring the latest, leave out posts tagged" },
  ],
  load: async ({ showSocial, featureNews, featuredPost, featuredLeaveOut }, context) => ({
    links: showSocial ? await artistLinks(context, "social") : [],
    featured: featureNews ? await featuredNewsPost(context, featuredPost, featuredLeaveOut) : null,
  }),
  classNames: [
    { selector: ".c-hero-banner", description: "Hero banner: the whole banner" },
    { selector: ".c-hero-banner--short, .c-hero-banner--medium, .c-hero-banner--tall, .c-hero-banner--photo", description: "Hero banner: its height (photo: the picture's own shape)" },
    { selector: ".c-hero-banner__image", description: "Hero banner: the picture" },
    { selector: ".c-hero-banner__panel", description: "Hero banner: the box holding the heading, text and button" },
    { selector: ".c-hero-banner__heading", description: "Hero banner: its heading (a p when set not to be a heading)" },
    { selector: ".c-hero-banner__text", description: "Hero banner: its text" },
    { selector: ".c-hero-banner__button", description: "Hero banner: its button" },
    { selector: ".c-hero-banner--fade, .c-hero-banner__fade", description: "Hero banner: with its fade into the Page, and the fade itself" },
    { selector: ".c-hero-banner__social", description: "Hero banner: the box holding the social icons down its right edge" },
    { selector: ".c-hero-banner__featured-row", description: "Hero banner: the Page-width row holding the featured News post over the bottom of the picture (tablets and wider)" },
    { selector: ".c-hero-banner__featured", description: "Hero banner: the featured News post (two thirds of the row)" },
    { selector: ".c-hero-banner__featured-date", description: "Hero banner: the featured post's date" },
    { selector: ".c-hero-banner__featured-title", description: "Hero banner: the featured post's title, linking to it" },
    { selector: ".c-hero-banner__featured-summary", description: "Hero banner: the featured post's summary" },
    { selector: ".c-hero-banner__icons", description: "Hero banner: the list of social icons (a row, a column from 64em)" },
    { selector: ".c-hero-banner__icons__item", description: "Hero banner: one social icon" },
    { selector: ".c-hero-banner__icons__link", description: "Hero banner: one social icon's link (a circle)" },
    { selector: ".c-hero-banner__icons__icon", description: "Hero banner: the icon itself (coloured with currentColor)" },
    { selector: ".c-hero-banner--vhs, .c-hero-banner__vhs", description: "Hero banner: with the VHS effect, and the effect's layers over the picture" },
    { selector: ".c-hero-banner__vhs-filters", description: "Hero banner VHS effect: the hidden SVG holding its colour fringe filters" },
    { selector: ".c-hero-banner__scanlines, .c-hero-banner__noise", description: "Hero banner VHS effect: the scanlines and the tape noise" },
    { selector: ".c-hero-banner__snow", description: "Hero banner VHS effect: the snow that clears as it tunes in" },
    { selector: ".c-hero-banner__tear", description: "Hero banner VHS effect: strips of the picture that tear sideways in a jolt (--1 to --6)" },
  ],
  css: `/* A label set not to be a heading still looks like one. */
p.c-hero-banner__heading {
  margin: 0;
  font-family: var(--bc-font-heading);
  color: var(--bc-heading-ink, inherit);
  text-transform: var(--bc-heading-case);
  line-height: 1.2;
}
.c-hero-banner {
  position: relative;
  display: grid;
  align-items: end;
  min-height: 50vh;
  overflow: hidden;
}
.c-hero-banner--short {
  min-height: 12rem;
}
.c-hero-banner--tall {
  min-height: 80vh;
}
.c-hero-banner--photo {
  min-height: auto;
}
/* The picture sets the banner's size, in its own shape; the panel shares its place. */
.c-hero-banner--photo .c-hero-banner__image {
  position: static;
  grid-area: 1 / 1;
  height: auto;
}
.c-hero-banner--photo .c-hero-banner__panel {
  grid-area: 1 / 1;
}
.c-hero-banner__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.c-hero-banner__panel {
  position: relative;
  z-index: 2;
  display: grid;
  gap: var(--bc-space-2);
  justify-items: start;
  max-width: 40rem;
  margin: var(--bc-space-4) var(--bc-space-3);
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
}
.c-hero-banner__fade {
  position: absolute;
  inset: 0;
  z-index: 1;
  /* Fades into the Page content below it. */
  background: linear-gradient(to top, var(--bc-color-content-background) 0%, color-mix(in srgb, var(--bc-color-content-background) 40%, transparent) 30%, transparent 60%);
  pointer-events: none;
}
.c-hero-banner__featured-row {
  display: none;
}
@media (min-width: 48em) {
  .c-hero-banner__featured-row {
    display: block;
    position: absolute;
    inset-inline: 0;
    bottom: 1.25rem;
    z-index: 2;
    max-width: var(--bc-content-width);
    margin-inline: auto;
    padding-inline: var(--bc-space-3);
    pointer-events: none;
  }
}
.c-hero-banner__featured {
  /* Two of three columns of a news row below, with their gap. */
  width: calc((100% - 2 * var(--bc-space-3)) * 2 / 3 + var(--bc-space-3));
  color: var(--bc-color-text);
  pointer-events: auto;
  /* An outline in the background colour keeps the words readable on any photo. */
  text-shadow:
    -1px 0 0 var(--bc-color-background),
    1px 0 0 var(--bc-color-background),
    0 -1px 0 var(--bc-color-background),
    0 1px 0 var(--bc-color-background),
    0 1px 2px var(--bc-color-background),
    0 0 14px var(--bc-color-background);
}
.c-hero-banner__featured-date {
  font-size: 0.975rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
}
.c-hero-banner__featured-title {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-text);
  font-size: 1.95rem;
}
@media (min-width: 64em) {
  .c-hero-banner__featured-title {
    font-size: 2.4375rem;
  }
}
.c-hero-banner__featured-title a {
  color: inherit;
  text-decoration: none;
}
.c-hero-banner__featured-title a:hover,
.c-hero-banner__featured-title a:focus-visible {
  color: var(--bc-color-primary);
}
.c-hero-banner__featured-summary {
  margin-block-start: var(--bc-space-1);
  font-size: 1.1375rem;
}
.c-hero-banner__social {
  position: absolute;
  top: var(--bc-space-2);
  right: var(--bc-space-3);
  z-index: 3;
}
.c-hero-banner__icons {
  display: flex;
  gap: var(--bc-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-hero-banner__icons__link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  min-height: 28px;
  border: 2px solid color-mix(in srgb, var(--bc-color-text) 70%, transparent);
  border-radius: 50%;
  background: color-mix(in srgb, var(--bc-color-background) 55%, transparent);
  color: var(--bc-color-text);
  backdrop-filter: blur(4px);
}
.c-hero-banner__icons__icon {
  width: 14px;
  height: 14px;
  fill: currentColor;
}
@media (min-width: 64em) {
  .c-hero-banner__icons {
    flex-direction: column;
  }
}
.c-hero-banner--vhs .c-hero-banner__image, .c-hero-banner__tear {
  /* Just larger than the banner, so the fringe's coloured edges stay out of sight. */
  transform: scale(1.006);
}
.c-hero-banner--vhs .c-hero-banner__image {
  filter: var(--c-hero-banner-fringe);
  animation: c-hero-banner-jolt 5s step-end 1;
}
.c-hero-banner__vhs, .c-hero-banner__vhs > * {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.c-hero-banner__vhs {
  overflow: hidden;
}
.c-hero-banner__vhs-filters {
  width: 0;
  height: 0;
}
.c-hero-banner__tear {
  object-fit: cover;
  opacity: 0;
  filter: var(--c-hero-banner-jolt);
  animation: c-hero-banner-tear 5s step-end 1;
}
.c-hero-banner__tear--1 { clip-path: inset(6% 0 85% 0); --c-hero-banner-tear: -2.1%; }
.c-hero-banner__tear--2 { clip-path: inset(21% 0 72% 0); --c-hero-banner-tear: 1.6%; }
.c-hero-banner__tear--3 { clip-path: inset(38% 0 52% 0); --c-hero-banner-tear: -1.2%; }
.c-hero-banner__tear--4 { clip-path: inset(55% 0 37% 0); --c-hero-banner-tear: 2.1%; }
.c-hero-banner__tear--5 { clip-path: inset(70% 0 24% 0); --c-hero-banner-tear: -1.7%; }
.c-hero-banner__tear--6 { clip-path: inset(84% 0 7% 0); --c-hero-banner-tear: 0.9%; }
.c-hero-banner__scanlines {
  background: repeating-linear-gradient(to bottom, color-mix(in srgb, var(--bc-color-background) 7%, transparent) 0 1px, transparent 1px 2px);
}
.c-hero-banner__vhs > .c-hero-banner__noise, .c-hero-banner__vhs > .c-hero-banner__snow {
  width: 200%;
  height: 200%;
}
.c-hero-banner__noise {
  mix-blend-mode: overlay;
  opacity: 0.12;
  animation: c-hero-banner-noise 0.4s steps(1) 12, c-hero-banner-settle 5s step-end forwards;
}
.c-hero-banner__snow {
  background: var(--bc-color-background);
  animation: c-hero-banner-noise 0.2s steps(1) 7, c-hero-banner-tune 1.25s ease-in forwards;
}
@keyframes c-hero-banner-tune {
  0%, 12% { opacity: 1; }
  100% { opacity: 0; visibility: hidden; }
}
@keyframes c-hero-banner-settle {
  to { visibility: hidden; }
}
@keyframes c-hero-banner-noise {
  0% { transform: translate(0, 0); }
  25% { transform: translate(-23%, -31%); }
  50% { transform: translate(-41%, -9%); }
  75% { transform: translate(-12%, -44%); }
}
/* Two jolts of about 1/6 s, at 2.4 s and 4.3 s: then the picture settles. */
@keyframes c-hero-banner-jolt {
  0% { filter: var(--c-hero-banner-fringe); }
  48% { filter: var(--c-hero-banner-jolt); }
  51.4% { filter: var(--c-hero-banner-fringe); }
  86% { filter: var(--c-hero-banner-jolt); }
  89.4% { filter: var(--c-hero-banner-fringe); }
}
@keyframes c-hero-banner-tear {
  0% { opacity: 0; transform: scale(1.006); }
  48% { opacity: 1; transform: translateX(var(--c-hero-banner-tear)) scale(1.006); }
  51.4% { opacity: 0; transform: scale(1.006); }
  86% { opacity: 1; transform: translateX(calc(var(--c-hero-banner-tear) * -0.7)) scale(1.006); }
  89.4% { opacity: 0; transform: scale(1.006); }
}
@media (prefers-reduced-motion: reduce) {
  .c-hero-banner--vhs .c-hero-banner__image { filter: none; transform: none; animation: none; }
  .c-hero-banner__vhs { display: none; }
}`,
  render: HeroBanner,
});

/* ---------- Call to action ---------- */

const callToActionSchema = z.object({
  heading: z.string().trim().max(200),
  text: z.string().trim().max(1000),
  label: z.string().trim().max(60),
  link: optionalLink,
  secondLabel: z.string().trim().max(60).default(""),
  secondLink: optionalLink.default(""),
  signedInText: z.string().trim().max(1000).default(""),
  signedInLabel: z.string().trim().max(60).default(""),
  signedInLink: optionalLink.default(""),
  frame: z.enum(["none", "box"]),
});
type CallToActionProps = z.infer<typeof callToActionSchema>;
/** Whether a Fan of the Artist is signed in, for what signed-in Fans see instead. */
type CallToActionData = { signedIn: boolean };

export const CALL_TO_ACTION_DEFAULTS: CallToActionProps = {
  heading: "",
  text: "",
  label: "",
  link: "",
  secondLabel: "",
  secondLink: "",
  signedInText: "",
  signedInLabel: "",
  signedInLink: "",
  frame: "box",
};

/**
 * A heading, a few words, one button and an optional second link, such as
 * Join the club: Sign up, or Members: log in. A signed-in Fan of the Artist
 * sees the signed-in words and button instead, when they are set. Shows
 * nothing without a heading or a button.
 */
export function CallToAction(props: CallToActionProps & { data?: CallToActionData }) {
  const { heading, frame } = props;
  const forFan = !!props.data?.signedIn;
  // Each part the signed-in version sets replaces its own; what it leaves empty stays as everyone sees it.
  const text = (forFan && props.signedInText) || props.text;
  const fanButton = forFan && !!props.signedInLabel && !!props.signedInLink;
  const label = fanButton ? props.signedInLabel : props.label;
  const link = fanButton ? props.signedInLink : props.link;
  const target = label && link ? linkTarget(link) : null;
  // The second link (such as Members: log in) is for visitors who aren't signed in.
  const secondTarget = !forFan && props.secondLabel && props.secondLink ? linkTarget(props.secondLink) : null;
  if (!heading && !target) return null;
  const lines = text ? text.split("\n") : [];
  return (
    <section className={`c-call-to-action c-call-to-action--${frame}`}>
      <div className="c-call-to-action__inner">
        {heading ? <h2 className="c-call-to-action__heading">{heading}</h2> : null}
        {lines.length > 0 ? (
          <p className="c-call-to-action__text">
            {lines.map((line, i) => (
              <Fragment key={i}>
                {i > 0 ? <br /> : null}
                {line}
              </Fragment>
            ))}
          </p>
        ) : null}
        {target ? (
          <p className="c-call-to-action__action">
            <a href={target.href} className="bc-button c-call-to-action__button">
              {label}
            </a>
            {secondTarget ? (
              <a href={secondTarget.href} className="c-call-to-action__second">
                {props.secondLabel}
              </a>
            ) : null}
          </p>
        ) : null}
      </div>
    </section>
  );
}

export const callToActionComponent = defineComponent<CallToActionProps, CallToActionData>({
  type: "call-to-action",
  name: "Call to action",
  description: "A heading, a few words and one button, such as Join the fan club: Sign up; signed-in Fans can see something else.",
  schema: callToActionSchema,
  defaults: CALL_TO_ACTION_DEFAULTS,
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Such as Join the fan club." },
    { name: "text", label: "Words", kind: "textarea", hint: "Optional: a line or two under the heading." },
    { name: "label", label: "Button label", kind: "text", hint: "Say what it does, such as Sign up." },
    { name: "link", label: "Button address", kind: "text", hint: linkHint },
    { name: "secondLabel", label: "Second link", kind: "text", hint: "Optional: a plain link beside the button, such as Members: log in." },
    { name: "secondLink", label: "Second link address", kind: "text", hint: linkHint },
    { name: "signedInText", label: "Words for signed-in Fans", kind: "textarea", hint: "Optional: what a signed-in Fan of the Artist sees instead." },
    { name: "signedInLabel", label: "Button label for signed-in Fans", kind: "text", hint: "Optional, such as Your membership." },
    { name: "signedInLink", label: "Button address for signed-in Fans", kind: "text", hint: linkHint },
    {
      name: "frame",
      label: "Look",
      kind: "select",
      options: [
        { value: "box", label: "In a box" },
        { value: "none", label: "Plain" },
      ],
    },
  ],
  load: async (_, context) => ({ signedIn: !!context.fan }),
  classNames: [
    { selector: ".c-call-to-action", description: "Call to action: the whole block" },
    { selector: ".c-call-to-action--box, .c-call-to-action--none", description: "Call to action: in a box or plain" },
    { selector: ".c-call-to-action__inner", description: "Call to action: the box holding its heading, words and button" },
    { selector: ".c-call-to-action__heading", description: "Call to action: its heading" },
    { selector: ".c-call-to-action__text", description: "Call to action: its words" },
    { selector: ".c-call-to-action__action", description: "Call to action: the paragraph holding the button" },
    { selector: ".c-call-to-action__button", description: "Call to action: the button" },
    { selector: ".c-call-to-action__second", description: "Call to action: the second link, beside the button" },
  ],
  css: `.c-call-to-action {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-call-to-action--box .c-call-to-action__inner {
  padding: var(--bc-space-4);
  border: 2px solid var(--bc-color-primary);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-call-to-action__heading {
  margin: 0;
}
.c-call-to-action__text {
  margin-block: var(--bc-space-2) 0;
  color: var(--bc-color-muted-text);
}
.c-call-to-action__action {
  margin-block: var(--bc-space-3) 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-2) var(--bc-space-3);
}
.c-call-to-action__button {
  min-height: 44px;
}
.c-call-to-action__second {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
}`,
  render: CallToAction,
});

/* ---------- Button ---------- */

const buttonSchema = z.object({
  label: z.string().trim().max(60),
  link: optionalLink,
  style: z.enum(["primary", "secondary"]),
  align: z.enum(["start", "center"]),
});
type ButtonProps = z.infer<typeof buttonSchema>;

/** One link styled as a button, such as Buy tickets or Shop: an address on the Site or anywhere on the web. */
export function Button({ label, link, style, align }: ButtonProps) {
  const target = label && link ? linkTarget(link) : null;
  if (!target) return null;
  return (
    <p className={`c-button c-button--${align}`}>
      <a href={target.href} className={`bc-button c-button__link c-button__link--${style}`}>
        {label}
      </a>
    </p>
  );
}

export const buttonComponent = defineComponent<ButtonProps>({
  type: "button",
  name: "Button",
  description: "A link styled as a button, such as Buy tickets, or Shop to link out to your existing online shop.",
  schema: buttonSchema,
  defaults: { label: "", link: "", style: "primary", align: "start" },
  fields: [
    { name: "label", label: "Label", kind: "text", hint: "Say where it goes, such as Shop or Buy tickets." },
    { name: "link", label: "Address", kind: "text", hint: linkHint },
    {
      name: "style",
      label: "Style",
      kind: "select",
      options: [
        { value: "primary", label: "Filled" },
        { value: "secondary", label: "Outline" },
      ],
    },
    {
      name: "align",
      label: "Position",
      kind: "select",
      options: [
        { value: "start", label: "Left" },
        { value: "center", label: "Centre" },
      ],
    },
  ],
  classNames: [
    { selector: ".c-button", description: "Button: the paragraph holding it" },
    { selector: ".c-button--start, .c-button--center", description: "Button: where it sits" },
    { selector: ".c-button__link", description: "Button: the button itself" },
    { selector: ".c-button__link--primary, .c-button__link--secondary", description: "Button: filled or outline" },
  ],
  css: `.c-button {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-button--center {
  text-align: center;
}
.c-button__link {
  min-height: 44px;
}
.c-button__link--secondary {
  background: transparent;
  color: var(--bc-color-primary);
}`,
  render: Button,
});

/* ---------- Embed ---------- */

const embedSchema = z.object({
  address: z
    .string()
    .trim()
    .max(4000)
    .refine((text) => text === "" || parseEmbed(text) !== null, "Use a Spotify, Bandcamp, YouTube or Vimeo address."),
  title: z.string().trim().max(200),
  size: z.enum(["compact", "standard", "tall"]),
});
type EmbedProps = z.infer<typeof embedSchema>;

/**
 * A Spotify, Bandcamp, YouTube or Vimeo player. Its title names it for
 * screen readers. Until the visitor allows cookies it shows a box offering
 * to, since every one of these players sets them.
 */
export function Embed({ address, title, size, data }: EmbedProps & { data?: PlayerConsentData }) {
  const player = address ? parseEmbed(address) : null;
  if (!player) return null;
  const name = title || `${player.name} player`;
  if (!data?.allowed) {
    return (
      <div className={`c-embed c-embed--${player.provider} c-embed--${size}`}>
        <PlayerConsent block="c-embed" service={player.name} title={name} returnPath={data?.returnPath ?? "/"} />
      </div>
    );
  }
  return (
    <div className={`c-embed c-embed--${player.provider} c-embed--${size}`}>
      <iframe
        className="c-embed__frame"
        src={player.src}
        title={name}
        loading="lazy"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}

export const embedComponent = defineComponent<EmbedProps, PlayerConsentData>({
  type: "embed",
  name: "Embed",
  description: "A Spotify, Bandcamp, YouTube or Vimeo player.",
  schema: embedSchema,
  defaults: { address: "", title: "", size: "standard" },
  fields: [
    {
      name: "address",
      label: "Address",
      kind: "textarea",
      hint: "Paste the Spotify, YouTube or Vimeo page address. For Bandcamp, paste the code from its Share / Embed box.",
    },
    { name: "title", label: "Title", kind: "text", hint: "Names the player for screen readers, such as Listen to Teenage Kicks." },
    {
      name: "size",
      label: "Player height",
      kind: "select",
      options: [
        { value: "compact", label: "Compact" },
        { value: "standard", label: "Standard" },
        { value: "tall", label: "Tall (with track list)" },
      ],
      hint: "For Spotify and Bandcamp. Videos are always 16:9.",
    },
  ],
  classNames: [
    { selector: ".c-embed", description: "Embed: the player's box" },
    { selector: ".c-embed--spotify, .c-embed--bandcamp, .c-embed--youtube, .c-embed--vimeo", description: "Embed: which player" },
    { selector: ".c-embed--compact, .c-embed--standard, .c-embed--tall", description: "Embed: its player height (Spotify and Bandcamp)" },
    { selector: ".c-embed__frame", description: "Embed: the player itself" },
    ...playerConsentClassNames("c-embed", "Embed"),
  ],
  load: async (_, context) => playerConsent(context),
  css: `.c-embed {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-embed__frame {
  display: block;
  width: 100%;
  border: 0;
  border-radius: var(--bc-radius);
}
.c-embed--compact .c-embed__frame { height: 152px; }
.c-embed--standard .c-embed__frame { height: 352px; }
.c-embed--tall .c-embed__frame { height: 470px; }
.c-embed--youtube .c-embed__frame,
.c-embed--vimeo .c-embed__frame {
  height: auto;
  aspect-ratio: 16 / 9;
}
${playerConsentCss("c-embed")}`,
  render: Embed,
});
