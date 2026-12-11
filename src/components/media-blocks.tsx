import { z } from "zod";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";
import { defineComponent } from "./definition";
import { parseEmbed } from "./embeds";
import type { MediaLookup } from "./media";
import { linkTarget } from "./site-links";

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
  headingLevel: z.enum(["1", "2"]),
  text: z.string().trim().max(500),
  buttonLabel: z.string().trim().max(60),
  buttonLink: optionalLink,
  height: z.enum(["short", "medium", "tall"]),
});
type HeroProps = z.infer<typeof heroSchema>;

/** A big picture across the Page with a heading, a line of text and a button laid over it. */
export function HeroBanner({ image, heading, headingLevel, text, buttonLabel, buttonLink, height, media }: HeroProps & { media: MediaLookup }) {
  const found = media(image);
  const picture = found?.kind === "image" ? found : null;
  const target = buttonLabel && buttonLink ? linkTarget(buttonLink) : null;
  if (!picture && !heading && !text) return null;
  const Heading = headingLevel === "1" ? "h1" : "h2";
  return (
    <section className={`c-hero-banner c-hero-banner--${height}`}>
      {picture ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="c-hero-banner__image"
          src={picture.src}
          srcSet={picture.srcSet}
          sizes="100vw"
          alt={picture.alt ?? ""}
          width={picture.width ?? undefined}
          height={picture.height ?? undefined}
        />
      ) : null}
      {heading || text || target ? (
        <div className="c-hero-banner__panel">
          {heading ? <Heading className="c-hero-banner__heading">{heading}</Heading> : null}
          {text ? <p className="c-hero-banner__text">{text}</p> : null}
          {target ? (
            <a href={target.href} className="bc-button c-hero-banner__button">
              {buttonLabel}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export const heroBannerComponent = defineComponent<HeroProps>({
  type: "hero-banner",
  name: "Hero banner",
  description: "A big picture across the Page, with a heading, a line of text and a button over it.",
  schema: heroSchema,
  defaults: { image: "", heading: "", headingLevel: "1", text: "", buttonLabel: "", buttonLink: "", height: "medium" },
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
      ],
      hint: "Each Page should have one main heading.",
    },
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
      ],
    },
  ],
  classNames: [
    { selector: ".c-hero-banner", description: "Hero banner: the whole banner" },
    { selector: ".c-hero-banner--short, .c-hero-banner--medium, .c-hero-banner--tall", description: "Hero banner: its height" },
    { selector: ".c-hero-banner__image", description: "Hero banner: the picture" },
    { selector: ".c-hero-banner__panel", description: "Hero banner: the box holding the heading, text and button" },
    { selector: ".c-hero-banner__heading", description: "Hero banner: its heading" },
    { selector: ".c-hero-banner__text", description: "Hero banner: its text" },
    { selector: ".c-hero-banner__button", description: "Hero banner: its button" },
  ],
  css: `.c-hero-banner {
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
.c-hero-banner__image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.c-hero-banner__panel {
  position: relative;
  display: grid;
  gap: var(--bc-space-2);
  justify-items: start;
  max-width: 40rem;
  margin: var(--bc-space-4) var(--bc-space-3);
  padding: var(--bc-space-3);
  border-radius: var(--bc-radius);
  background: var(--bc-color-background);
}`,
  render: HeroBanner,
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
