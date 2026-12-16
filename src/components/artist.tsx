import { randomUUID } from "node:crypto";
import { z } from "zod";
import { type ArtistProfile } from "../content/artist-profile";
import { formatSiteDay } from "../content/dates";
import { type PressQuote } from "../content/press";
import { fileAbout, photoDownloadAbout } from "../media/file-about";
import { SAMPLE_FILE_HREF, siteArtistProfile, siteLineup, sitePressQuotes } from "../content/sample-artist";
import { loadListMedia } from "../content/sample-content";
import { loadArtistMedia } from "../media/media";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { focusStyle, mediaUrl, resolveMedia, type MediaLookup, type ResolvedMedia } from "./media";
import { HeroVideo } from "./hero-video";
import { RichTextBlocks, underHeading } from "./rich-text";
import { LINK_HINT, linkTarget, optionalLinkSchema } from "./site-links";

/**
 * Artist Components: the bio, a hero banner, the Line-up member grid, press
 * quotes, the Artist's links, and the press kit pieces an EPK page is built
 * from (press photos, tech rider, booking contact). All read the Artist
 * profile (src/content/artist-profile.ts), Line-up and press quotes, which
 * every Site of the Artist shares.
 */

/** The Artist's described images by id, ready to show; any gone or no longer an image drop out. */
async function imagesOf(context: ComponentContext, ids: string[]) {
  // In a preview, Sample content's pictures too (src/content/sample-artist.ts).
  const found = await loadListMedia(context, ids);
  // A New Site wizard's photos, in its previews (#295).
  const given = new Map(context.previewArtist?.photos.map((photo) => [photo.id, photo]));
  return ids.flatMap((id) => {
    const photo = given.get(id);
    if (photo) return [photo];
    const item = found.get(id);
    return item?.kind === "image" ? [resolveMedia(item)] : [];
  });
}

/** `eager`: the picture heads the Page, so it is fetched first rather than when scrolled near (#151). */
function Img({ image, sizes, className, eager = false }: { image: ResolvedMedia; sizes: string; className?: string; eager?: boolean }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={image.src}
      style={focusStyle(image)}
      srcSet={image.srcSet}
      sizes={sizes}
      alt={image.alt ?? ""}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={eager ? undefined : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      decoding="async"
    />
  );
}

const headingField = { name: "heading", label: "Heading", kind: "text", hint: "Optional." } as const;
const heading = z.string().trim().max(200);

/* ---------- Bio ---------- */

const bioSchema = z.object({ heading, length: z.enum(["short", "long", "both"]), showLogo: z.boolean(), showGenre: z.boolean(), showPhoto: z.boolean().default(false) });
type BioProps = z.infer<typeof bioSchema>;
/** `photo`: the profile's first hero picture, shown beside the bio when set to. */
type BioData = { profile: ArtistProfile; logo: ResolvedMedia | null; photo: ResolvedMedia | null } | null;

/** The Artist's bio: short, long or both, with its logo and genre if chosen, and its photo beside it (the Sidebar layout primitive). */
export function ArtistBio({ heading, length, showLogo, showGenre, showPhoto, data, media }: BioProps & { data: BioData; media?: MediaLookup }) {
  if (!data) return null;
  const { profile, logo, photo } = data;
  const short = length !== "long" && profile.shortBio ? profile.shortBio : "";
  const long = length !== "short" ? profile.longBio : [];
  if (!short && long.length === 0 && !(showLogo && logo)) return null;
  const text = (
    <>
      {showLogo && logo ? <Img image={logo} sizes="16rem" className="c-artist-bio__logo" /> : null}
      {showGenre && profile.genre ? <p className="c-artist-bio__genre">{profile.genre}</p> : null}
      {short ? <p className="c-artist-bio__short">{short}</p> : null}
      {long.length > 0 ? (
        <div className="c-artist-bio__long">
          <RichTextBlocks blocks={underHeading(long, !!heading)} media={media} />
        </div>
      ) : null}
    </>
  );
  return (
    <section className={showPhoto && photo ? "c-artist-bio c-artist-bio--with-photo" : "c-artist-bio"} aria-label={heading ? undefined : `About ${profile.name}`}>
      {heading ? <h2 className="c-artist-bio__heading">{heading}</h2> : null}
      {showPhoto && photo ? (
        <div className="c-artist-bio__inner bc-sidebar">
          <Img image={photo} sizes="(min-width: 48rem) 20rem, 100vw" className="c-artist-bio__photo" />
          <div className="c-artist-bio__text">{text}</div>
        </div>
      ) : (
        text
      )}
    </section>
  );
}

export const artistBioComponent = defineComponent<BioProps, BioData>({
  type: "artist-bio",
  name: "Artist bio",
  description: "The Artist's short or long bio from its profile, with its logo and genre.",
  schema: bioSchema,
  defaults: { heading: "", length: "long", showLogo: false, showGenre: false, showPhoto: false },
  fields: [
    headingField,
    {
      name: "length",
      label: "Bio",
      kind: "select",
      options: [
        { value: "short", label: "Short bio" },
        { value: "long", label: "Long bio" },
        { value: "both", label: "Short bio, then the long bio" },
      ],
    },
    { name: "showLogo", label: "Show the logo", kind: "checkbox" },
    { name: "showGenre", label: "Show the genre", kind: "checkbox" },
    { name: "showPhoto", label: "Show the Artist's photo beside the bio", kind: "checkbox", hint: "The first hero picture from the Artist profile. Above the bio on narrow screens." },
  ],
  async load({ showPhoto }, context) {
    const profile = await siteArtistProfile(context);
    if (!profile) return null;
    const [logo] = profile.logo ? await imagesOf(context, [profile.logo]) : [];
    const [photo] = showPhoto && profile.heroImages[0] ? await imagesOf(context, [profile.heroImages[0]]) : [];
    return { profile, logo: logo ?? null, photo: photo ?? null };
  },
  classNames: [
    { selector: ".c-artist-bio", description: "Artist bio: the whole bio" },
    { selector: ".c-artist-bio__heading", description: "Artist bio: its heading" },
    { selector: ".c-artist-bio__logo", description: "Artist bio: the logo" },
    { selector: ".c-artist-bio__genre", description: "Artist bio: the genre" },
    { selector: ".c-artist-bio__short", description: "Artist bio: the short bio" },
    { selector: ".c-artist-bio__long", description: "Artist bio: the long bio" },
    { selector: ".c-artist-bio--with-photo", description: "Artist bio: with the Artist's photo beside it" },
    { selector: ".c-artist-bio__inner", description: "Artist bio: the photo and the text, side by side (a Sidebar layout primitive)" },
    { selector: ".c-artist-bio__photo", description: "Artist bio: the Artist's photo" },
    { selector: ".c-artist-bio__text", description: "Artist bio: the text beside the photo" },
  ],
  css: `.c-artist-bio {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-artist-bio--with-photo {
  max-width: var(--bc-content-width);
}
.c-artist-bio__photo {
  width: 100%;
  height: auto;
}
.c-artist-bio__logo {
  display: block;
  max-width: 16rem;
  height: auto;
  margin-block-end: var(--bc-space-2);
}
.c-artist-bio__genre {
  color: var(--bc-color-muted-text);
}
.c-artist-bio__short {
  margin-block: var(--bc-space-2);
}
.c-artist-bio__long > * + * {
  margin-block-start: var(--bc-space-2);
}`,
  render: ArtistBio,
});

/* ---------- Hero ---------- */

const heroSchema = z.object({
  showName: z.boolean(),
  showShortBio: z.boolean(),
  video: z.union([z.uuid(), z.literal("")]).default(""),
  buttonLabel: z.string().trim().max(60).default(""),
  buttonLink: optionalLinkSchema.default(""),
});
type HeroProps = z.infer<typeof heroSchema>;
type HeroData = { name: string; shortBio: string; image: ResolvedMedia | null } | null;

/**
 * A banner of the Artist's first hero image, with its name as the Page's main
 * heading, the short bio and a button. With a video chosen, the video loops
 * over the image, muted, once the browser's script runs (src/components/hero-video.tsx);
 * the image is its still, so without one the video isn't shown.
 */
export function ArtistHero({ showName, showShortBio, video, buttonLabel, buttonLink, media, data }: HeroProps & { media: MediaLookup; data: HeroData }) {
  const found = media(video);
  const clip = found?.kind === "video" ? found : null;
  if (!data || (!data.image && !showName)) return null;
  const target = buttonLabel && buttonLink ? linkTarget(buttonLink) : null;
  const image = data.image ? <Img image={data.image} sizes="100vw" className="c-artist-hero__image" eager /> : null;
  return (
    <section className="c-artist-hero" aria-label={showName ? undefined : data.name}>
      {clip && image ? (
        <div className="c-artist-hero__media">
          {image}
          <HeroVideo src={clip.src} block="c-artist-hero" />
        </div>
      ) : (
        image
      )}
      {showName || (showShortBio && data.shortBio) || target ? (
        <div className="c-artist-hero__text">
          {showName ? <h1>{data.name}</h1> : null}
          {showShortBio && data.shortBio ? <p className="c-artist-hero__bio">{data.shortBio}</p> : null}
          {target ? (
            <a href={target.href} className="bc-button c-artist-hero__button">
              {buttonLabel}
            </a>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export const artistHeroComponent = defineComponent<HeroProps, HeroData>({
  type: "artist-hero",
  name: "Artist hero",
  description: "The first hero image from the Artist profile, full width, with the Artist's name, short bio and a button; optionally a muted looping video over it.",
  schema: heroSchema,
  defaults: { showName: true, showShortBio: false, video: "", buttonLabel: "", buttonLink: "" },
  fields: [
    { name: "showName", label: "Show the Artist's name as the Page's main heading", kind: "checkbox" },
    { name: "showShortBio", label: "Show the short bio", kind: "checkbox" },
    { name: "buttonLabel", label: "Button label", kind: "text", hint: "Optional, such as Tour dates or Listen now." },
    { name: "buttonLink", label: "Button address", kind: "text", hint: LINK_HINT },
    {
      name: "video",
      label: "Background video",
      kind: "media",
      accept: "video",
      hint: "Optional: a short clip from the media library, played on a loop with no sound and a Pause button. Visitors who ask their device for less motion or to save data, or whose browser runs no scripts, see the hero image from the Artist profile instead; without one the video isn't shown. Keep it small: a few seconds, under 10 MB.",
    },
  ],
  async load(_, context) {
    const profile = await siteArtistProfile(context);
    if (!profile) return null;
    const [image] = await imagesOf(context, profile.heroImages.slice(0, 1));
    return { name: profile.name, shortBio: profile.shortBio, image: image ?? null };
  },
  classNames: [
    { selector: ".c-artist-hero", description: "Artist hero: the whole banner" },
    { selector: ".c-artist-hero__image", description: "Artist hero: the image" },
    { selector: ".c-artist-hero__text", description: "Artist hero: the name and short bio" },
    { selector: ".c-artist-hero h1", description: "Artist hero: the Artist's name" },
    { selector: ".c-artist-hero__bio", description: "Artist hero: the short bio" },
    { selector: ".c-artist-hero__button", description: "Artist hero: its button" },
    { selector: ".c-artist-hero__media", description: "Artist hero: with a background video, the box holding the image and the video over it" },
    { selector: ".c-artist-hero__video", description: "Artist hero: the background video ([data-playing] once its first frame shows; until then it is see-through)" },
    { selector: ".c-artist-hero__pause", description: "Artist hero: the button over the top corner of the video, Pause video or (while paused) Play video" },
  ],
  css: `.c-artist-hero {
  margin-block-end: var(--bc-space-4);
}
.c-artist-hero__image {
  display: block;
  width: 100%;
  height: auto;
  max-height: 80vh;
  object-fit: cover;
}
.c-artist-hero__text {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto 0;
  padding-inline: var(--bc-space-3);
}
.c-artist-hero__bio {
  margin-block-start: var(--bc-space-1);
}
.c-artist-hero__button {
  margin-block-start: var(--bc-space-2);
}
.c-artist-hero__media {
  position: relative;
}
/* The video covers the still picture, which shows until its first frame does. */
.c-artist-hero__video {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  opacity: 0;
}
.c-artist-hero__video[data-playing] {
  opacity: 1;
}
.c-artist-hero__pause {
  position: absolute;
  inset-block-start: var(--bc-space-2);
  inset-inline-end: var(--bc-space-2);
  z-index: 3;
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid var(--bc-color-text);
  border-radius: var(--bc-radius);
  background: color-mix(in srgb, var(--bc-color-background) 85%, transparent);
  color: var(--bc-color-text);
  font: inherit;
  font-size: 0.875rem;
  font-weight: 700;
  cursor: pointer;
}
/* Two rings, so focus shows over any frame of the video. */
.c-artist-hero__pause:focus-visible {
  outline: 3px solid var(--bc-color-text);
  outline-offset: 2px;
  box-shadow: 0 0 0 5px var(--bc-color-background);
}
@media (prefers-reduced-motion: reduce) {
  .c-artist-hero__video,
  .c-artist-hero__pause {
    display: none;
  }
}`,
  render: ArtistHero,
});

/* ---------- Line-up ---------- */

const lineupSchema = z.object({ heading, which: z.enum(["current", "past", "all"]), showPhotos: z.boolean(), showBios: z.boolean() });
type LineupProps = z.infer<typeof lineupSchema>;
type ShownMember = { id: string; name: string; role: string; bio: string; current: boolean; photo: ResolvedMedia | null };

/** The Line-up member grid: current, past or all members in their order, with photos, roles and bios. */
export function LineupGrid({ heading, which, showPhotos, showBios, data }: LineupProps & { data: ShownMember[] }) {
  if (data.length === 0) return null;
  const Name = heading ? ("h3" as const) : ("h2" as const);
  const label = which === "past" ? "Former line-up" : "Line-up";
  return (
    <section className="c-lineup-grid" aria-label={heading ? undefined : label}>
      {heading ? <h2 className="c-lineup-grid__heading">{heading}</h2> : null}
      <ul className="c-lineup-grid__items">
        {data.map((member) => (
          <li key={member.id} className="c-lineup-grid__member">
            {showPhotos && member.photo ? <Img image={member.photo} sizes="(min-width: 40rem) 15rem, 50vw" className="c-lineup-grid__photo" /> : null}
            <Name className="c-lineup-grid__name">{member.name}</Name>
            {member.role || (which === "all" && !member.current) ? (
              <p className="c-lineup-grid__role">
                {member.role}
                {which === "all" && !member.current ? <span className="c-lineup-grid__former">{member.role ? " (former)" : "Former"}</span> : null}
              </p>
            ) : null}
            {showBios && member.bio ? <p className="c-lineup-grid__bio">{member.bio}</p> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export const lineupGridComponent = defineComponent<LineupProps, ShownMember[]>({
  type: "lineup-grid",
  name: "Line-up",
  description: "The Artist's Line-up members in their order, with photos, roles and bios: current, past or all.",
  schema: lineupSchema,
  defaults: { heading: "The band", which: "current", showPhotos: true, showBios: false },
  fields: [
    headingField,
    {
      name: "which",
      label: "Members",
      kind: "select",
      options: [
        { value: "current", label: "Current members" },
        { value: "past", label: "Past members" },
        { value: "all", label: "Everyone, current and past" },
      ],
    },
    { name: "showPhotos", label: "Show photos", kind: "checkbox" },
    { name: "showBios", label: "Show bios", kind: "checkbox" },
  ],
  async load({ which }, context) {
    const members = (await siteLineup(context)).filter((m) => which === "all" || m.current === (which === "current"));
    const photos = new Map((await imagesOf(context, members.flatMap((m) => (m.photo ? [m.photo] : [])))).map((p) => [p.id, p]));
    return members.map((m) => ({ id: m.id, name: m.name, role: m.role, bio: m.bio, current: m.current, photo: (m.photo && photos.get(m.photo)) || null }));
  },
  classNames: [
    { selector: ".c-lineup-grid", description: "Line-up: the whole grid" },
    { selector: ".c-lineup-grid__heading", description: "Line-up: its heading" },
    { selector: ".c-lineup-grid__items", description: "Line-up: the members" },
    { selector: ".c-lineup-grid__member", description: "Line-up: one member" },
    { selector: ".c-lineup-grid__photo", description: "Line-up: a member's photo" },
    { selector: ".c-lineup-grid__name", description: "Line-up: a member's name" },
    { selector: ".c-lineup-grid__role", description: "Line-up: a member's role" },
    { selector: ".c-lineup-grid__former", description: "Line-up: marks a former member when showing everyone" },
    { selector: ".c-lineup-grid__bio", description: "Line-up: a member's bio" },
  ],
  css: `.c-lineup-grid {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-lineup-grid__heading {
  margin-block-end: var(--bc-space-3);
}
.c-lineup-grid__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(13rem, 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-lineup-grid__photo {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  object-fit: cover;
  margin-block-end: var(--bc-space-1);
}
.c-lineup-grid__role {
  color: var(--bc-color-muted-text);
}
.c-lineup-grid__bio {
  margin-block-start: var(--bc-space-1);
  white-space: pre-line;
}`,
  render: LineupGrid,
});

/* ---------- Press quotes ---------- */

const pressSchema = z.object({ heading, limit: z.number().int().min(1).max(50), showDates: z.boolean() });
type PressProps = z.infer<typeof pressSchema>;

/** Press quotes, newest first: each quote with its outlet, linking to the article. */
export function PressQuotes({ heading, showDates, data }: PressProps & { data: PressQuote[] }) {
  if (data.length === 0) return null;
  return (
    <section className="c-press-quotes" aria-label={heading ? undefined : "Press"}>
      {heading ? <h2 className="c-press-quotes__heading">{heading}</h2> : null}
      <ul className="c-press-quotes__items">
        {data.map((quote) => (
          <li key={quote.id} className="c-press-quotes__item">
            <figure>
              <blockquote cite={quote.link ?? undefined}>
                <p>{quote.quote}</p>
              </blockquote>
              <figcaption className="c-press-quotes__source">
                {quote.link ? <a href={quote.link}>{quote.outlet}</a> : quote.outlet}
                {showDates && quote.date ? (
                  <>
                    {", "}
                    <time dateTime={quote.date}>{formatSiteDay(quote.date)}</time>
                  </>
                ) : null}
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const pressQuotesComponent = defineComponent<PressProps, PressQuote[]>({
  type: "press-quotes",
  name: "Press quotes",
  description: "Quotes from the press about the Artist, newest first, each naming and linking its outlet.",
  schema: pressSchema,
  defaults: { heading: "Press", limit: 6, showDates: false },
  fields: [
    headingField,
    { name: "limit", label: "How many quotes", kind: "number", hint: "From 1 to 50." },
    { name: "showDates", label: "Show dates", kind: "checkbox" },
  ],
  load: ({ limit }, context) => sitePressQuotes(context, limit),
  classNames: [
    { selector: ".c-press-quotes", description: "Press quotes: the whole list" },
    { selector: ".c-press-quotes__heading", description: "Press quotes: its heading" },
    { selector: ".c-press-quotes__items", description: "Press quotes: the quotes" },
    { selector: ".c-press-quotes__item", description: "Press quotes: one quote with its source" },
    { selector: ".c-press-quotes blockquote", description: "Press quotes: the quote itself" },
    { selector: ".c-press-quotes__source", description: "Press quotes: the outlet (linking to the article) and date" },
  ],
  css: `.c-press-quotes {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-press-quotes__heading {
  margin-block-end: var(--bc-space-3);
}
.c-press-quotes__items {
  display: grid;
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-press-quotes figure,
.c-press-quotes blockquote {
  margin: 0;
}
.c-press-quotes__source {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}`,
  render: PressQuotes,
});

/* ---------- Links ---------- */

const linksSchema = z.object({ heading, which: z.enum(["social", "supporter", "both"]) });
type LinksProps = z.infer<typeof linksSchema>;
type LinksData = { social: ArtistProfile["socialLinks"]; supporter: ArtistProfile["supporterLinks"] } | null;

/** The Artist's social links, its supporter links, or both, from its profile. */
export function ArtistLinks({ heading, which, data }: LinksProps & { data: LinksData }) {
  if (!data) return null;
  const links = [...(which !== "supporter" ? data.social : []), ...(which !== "social" ? data.supporter : [])];
  if (links.length === 0) return null;
  const label = which === "supporter" ? "Support us" : which === "social" ? "Follow us" : "Links";
  return (
    <nav className={`c-artist-links c-artist-links--${which}`} aria-label={heading || label}>
      {heading ? <h2 className="c-artist-links__heading">{heading}</h2> : null}
      <ul className="c-artist-links__items">
        {links.map((link, i) => (
          <li key={i}>
            <a href={link.url} className="c-artist-links__link">
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export const artistLinksComponent = defineComponent<LinksProps, LinksData>({
  type: "artist-links",
  name: "Artist links",
  description: "The Artist's social links, supporter links (such as Patreon or merch), or both, from its profile.",
  schema: linksSchema,
  defaults: { heading: "", which: "social" },
  fields: [
    headingField,
    {
      name: "which",
      label: "Links",
      kind: "select",
      options: [
        { value: "social", label: "Social links" },
        { value: "supporter", label: "Supporter links" },
        { value: "both", label: "Both" },
      ],
    },
  ],
  async load(_, context) {
    const profile = await siteArtistProfile(context);
    return profile && { social: profile.socialLinks, supporter: profile.supporterLinks };
  },
  classNames: [
    { selector: ".c-artist-links", description: "Artist links: the whole list" },
    { selector: ".c-artist-links--social, .c-artist-links--supporter, .c-artist-links--both", description: "Artist links: which links it shows" },
    { selector: ".c-artist-links__heading", description: "Artist links: its heading" },
    { selector: ".c-artist-links__items", description: "Artist links: the links" },
    { selector: ".c-artist-links__link", description: "Artist links: one link" },
  ],
  css: `.c-artist-links {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-artist-links__items {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
  padding: 0;
  list-style: none;
}
.c-artist-links__link {
  display: inline-block;
  padding-block: var(--bc-space-1);
}`,
  render: ArtistLinks,
});

/* ---------- EPK pieces ---------- */

const pressPhotosSchema = z.object({
  heading,
  intro: z.string().trim().max(300).default(""),
  layout: z.enum(["link", "photo"]).default("link"),
  showCaptions: z.boolean().default(false),
  /** "4:3" crops each photo to that shape in the grid (the download is the whole photo). */
  ratio: z.enum(["natural", "4:3"]).default("natural"),
  emptyText: z.string().trim().max(200).default(""),
});
type PressPhotosProps = z.infer<typeof pressPhotosSchema>;

/** A press photo's caption and credit, when it has either. */
function PhotoCaption({ photo }: { photo: ResolvedMedia }) {
  if (!photo.caption && !photo.credit) return null;
  return (
    <figcaption className="c-press-photos__caption">
      {photo.caption}
      {photo.caption && photo.credit ? " " : null}
      {photo.credit ? <span className="c-press-photos__credit">{`Photo: ${photo.credit}`}</span> : null}
    </figcaption>
  );
}

/**
 * Press photos to download, from the Artist profile, at the largest size
 * the media library keeps: each with a download link under it, or (layout "photo") the photo
 * itself as the link. Captions and credits come from the media library.
 */
export function PressPhotos({ heading, intro, layout, showCaptions, ratio, emptyText, data }: PressPhotosProps & { data: ResolvedMedia[] }) {
  if (data.length === 0 && !emptyText) return null;
  return (
    <section className={ratio === "4:3" ? "c-press-photos c-press-photos--crop" : "c-press-photos"} aria-label={heading ? undefined : "Press photos"}>
      {heading ? <h2 className="c-press-photos__heading">{heading}</h2> : null}
      {data.length === 0 ? (
        <p className="c-press-photos__empty">{emptyText}</p>
      ) : (
        <>
          {intro ? <p className="c-press-photos__intro">{intro}</p> : null}
          <ul className="c-press-photos__items">
            {data.map((photo, i) => {
              // The largest copy the library keeps: an image's uploaded original is never served.
              const download = photo.src;
              // The link's name is the photo's: what it shows, or its title when marked decorative.
              const image = { ...photo, alt: photo.alt || photo.title };
              return (
                <li key={photo.id} className="c-press-photos__item">
                  <figure className="c-press-photos__figure">
                    {layout === "photo" ? (
                      <a href={download} download className="c-press-photos__photo-link">
                        <Img image={image} sizes="(min-width: 40rem) 20rem, 100vw" />
                        <span className="bc-visually-hidden">{` (download, ${photoDownloadAbout(photo)})`}</span>
                      </a>
                    ) : (
                      <Img image={photo} sizes="(min-width: 40rem) 20rem, 100vw" />
                    )}
                    {showCaptions ? <PhotoCaption photo={photo} /> : null}
                  </figure>
                  {layout === "link" ? (
                    <a href={download} download className="c-press-photos__download">
                      {`Download photo ${i + 1}`}
                      <span className="bc-visually-hidden">{`: ${photo.alt || photo.title}`}</span>
                      <span className="c-press-photos__about">{` (${photoDownloadAbout(photo)})`}</span>
                    </a>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

export const pressPhotosComponent = defineComponent<PressPhotosProps, ResolvedMedia[]>({
  type: "press-photos",
  name: "Press photos",
  description: "The press photos from the Artist profile, each downloading at full size. For EPK and press kit pages.",
  schema: pressPhotosSchema,
  defaults: { heading: "Press photos", intro: "", layout: "link", showCaptions: false, ratio: "natural", emptyText: "" },
  fields: [
    headingField,
    { name: "intro", label: "Introduction", kind: "textarea", hint: "Optional. Shown above the photos, such as Please credit the photographer." },
    {
      name: "layout",
      label: "Downloading",
      kind: "select",
      options: [
        { value: "link", label: "A download link under each photo" },
        { value: "photo", label: "Click a photo to download it" },
      ],
    },
    { name: "showCaptions", label: "Show captions and credits", kind: "checkbox", hint: "From each photo's details in the media library." },
    {
      name: "ratio",
      label: "Photo shape",
      kind: "select",
      options: [
        { value: "natural", label: "As taken" },
        { value: "4:3", label: "Cropped to 4:3 in the grid" },
      ],
    },
    { name: "emptyText", label: "When there are none", kind: "text", hint: "Optional, such as Press material coming soon. Leave empty to show nothing." },
  ],
  async load(_, context) {
    const profile = await siteArtistProfile(context);
    return profile ? imagesOf(context, profile.pressPhotos) : [];
  },
  classNames: [
    { selector: ".c-press-photos", description: "Press photos: the whole set" },
    { selector: ".c-press-photos--crop", description: "Press photos: the set, with each photo cropped to 4:3" },
    { selector: ".c-press-photos__heading", description: "Press photos: its heading" },
    { selector: ".c-press-photos__intro", description: "Press photos: the introduction above the photos" },
    { selector: ".c-press-photos__empty", description: "Press photos: the words shown when there are none" },
    { selector: ".c-press-photos__items", description: "Press photos: the photos" },
    { selector: ".c-press-photos__item", description: "Press photos: one photo and its download link" },
    { selector: ".c-press-photos__figure", description: "Press photos: a photo with its caption" },
    { selector: ".c-press-photos__photo-link", description: "Press photos: a photo that downloads when clicked" },
    { selector: ".c-press-photos__caption", description: "Press photos: a photo's caption and credit" },
    { selector: ".c-press-photos__credit", description: "Press photos: who to credit for a photo" },
    { selector: ".c-press-photos__download", description: "Press photos: a download link" },
    { selector: ".c-press-photos__about", description: "Press photos: the download's type and size in pixels, in its link" },
  ],
  css: `.c-press-photos {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-press-photos__heading,
.c-press-photos__intro {
  margin-block-end: var(--bc-space-3);
}
.c-press-photos__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-press-photos__figure {
  margin: 0;
}
.c-press-photos__item img {
  display: block;
  width: 100%;
  height: auto;
}
.c-press-photos--crop .c-press-photos__item img {
  aspect-ratio: 4 / 3;
  object-fit: cover;
}
.c-press-photos__photo-link {
  display: block;
}
.c-press-photos__photo-link:hover img,
.c-press-photos__photo-link:focus-visible img {
  opacity: 0.85;
}
.c-press-photos__caption {
  padding-block-start: var(--bc-space-1);
}
.c-press-photos__credit {
  display: block;
  color: var(--bc-color-muted-text);
}
.c-press-photos__download {
  display: inline-block;
  padding-block: var(--bc-space-1);
}`,
  render: PressPhotos,
});

/* ---------- Downloads ---------- */

/** How many files one Downloads box offers. */
const DOWNLOAD_SLOTS = [1, 2, 3] as const;
const fileId = z.union([z.uuid(), z.literal("")]).default("");
const label = z.string().trim().max(100).default("");
const downloadsSchema = z.object({ heading, file1: fileId, label1: label, file2: fileId, label2: label, file3: fileId, label3: label });
type DownloadsProps = z.infer<typeof downloadsSchema>;
/** What the Sample content file is, said with its links in previews. */
const SAMPLE_FILE_ABOUT = "PDF, 120 KB";

/** `about`: its type and size (src/media/file-about.ts), said in the link. */
type Download = { href: string; label: string; about: string };

/** Files from the media library to download, such as a logo pack or a one-sheet; shows nothing when none is set. */
export function Downloads({ heading, data }: DownloadsProps & { data: Download[] }) {
  if (data.length === 0) return null;
  // Rendered on the server only, so a fresh id keeps two boxes on one Page apart.
  const headingId = `c-downloads-${randomUUID().slice(0, 8)}`;
  return (
    <section className="c-downloads" aria-labelledby={heading ? headingId : undefined} aria-label={heading ? undefined : "Downloads"}>
      {heading ? (
        <h2 id={headingId} className="c-downloads__heading">
          {heading}
        </h2>
      ) : null}
      <ul className="c-downloads__items">
        {data.map((file, i) => (
          <li key={i} className="c-downloads__item">
            <a href={file.href} download className="bc-button c-downloads__link">
              {file.label}
              <span className="c-downloads__about">{` (${file.about})`}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

export const downloadsComponent = defineComponent<DownloadsProps, Download[]>({
  type: "downloads",
  name: "Downloads",
  description: "Up to three files from the media library to download, such as a logo pack or a press one-sheet. For press kit pages.",
  schema: downloadsSchema,
  defaults: { heading: "Downloads", file1: "", label1: "", file2: "", label2: "", file3: "", label3: "" },
  fields: [
    headingField,
    ...DOWNLOAD_SLOTS.flatMap((n) => [
      { name: `file${n}`, label: `File ${n}`, kind: "media", accept: "file", hint: n === 1 ? "A PDF or .zip from the media library. Files left empty don't show." : undefined } as const,
      { name: `label${n}`, label: `File ${n} link text`, kind: "text", hint: n === 1 ? "Such as Download logo pack. Leave empty for Download and the file's title." : undefined } as const,
    ]),
  ],
  async load(props, context) {
    const chosen = DOWNLOAD_SLOTS.map((n) => ({ id: props[`file${n}`], label: props[`label${n}`] })).filter((slot) => slot.id);
    // In a preview, with no files chosen yet, Sample content shows how the list looks.
    if (chosen.length === 0 && context.isPreview) return [{ href: SAMPLE_FILE_HREF, label: "Sample download", about: SAMPLE_FILE_ABOUT }, { href: SAMPLE_FILE_HREF, label: "Sample download", about: "ZIP, 2.4 MB" }];
    const found = await loadArtistMedia(context.db, context.artistId, chosen.map((slot) => slot.id));
    return chosen.flatMap((slot) => {
      const file = found.get(slot.id);
      return file?.kind === "file" ? [{ href: mediaUrl(file.id, "original", file.fileVersion), label: slot.label || `Download ${file.title}`, about: fileAbout(file) }] : [];
    });
  },
  classNames: [
    { selector: ".c-downloads", description: "Downloads: the whole box" },
    { selector: ".c-downloads__heading", description: "Downloads: its heading" },
    { selector: ".c-downloads__items", description: "Downloads: the list of files" },
    { selector: ".c-downloads__item", description: "Downloads: one file" },
    { selector: ".c-downloads__link", description: "Downloads: a file's download button" },
    { selector: ".c-downloads__about", description: "Downloads: a file's type and size, in its button" },
  ],
  css: `.c-downloads {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-downloads__heading {
  margin-block-end: var(--bc-space-3);
}
.c-downloads__items {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
  padding: 0;
  list-style: none;
}
.c-downloads__link {
  min-height: 44px;
}`,
  render: Downloads,
});

const techRiderSchema = z.object({ label: z.string().trim().max(200) });
type TechRiderProps = z.infer<typeof techRiderSchema>;
/** `about`: the file's type and size (src/media/file-about.ts), said in the link. */
type TechRiderData = { href: string; about: string } | null;

/** A link to download the Artist's tech rider, if its profile has one. */
export function TechRider({ label, data }: TechRiderProps & { data: TechRiderData }) {
  if (!data) return null;
  return (
    <p className="c-tech-rider">
      <a href={data.href} className="bc-button">
        {label || "Download the tech rider"}
        <span className="c-tech-rider__about">{` (${data.about})`}</span>
      </a>
    </p>
  );
}

export const techRiderComponent = defineComponent<TechRiderProps, TechRiderData>({
  type: "tech-rider",
  name: "Tech rider",
  description: "A download link for the tech rider from the Artist profile. For EPK pages.",
  schema: techRiderSchema,
  defaults: { label: "" },
  fields: [{ name: "label", label: "Link text", kind: "text", hint: "Optional. Leave empty for Download the tech rider." }],
  async load(_, context) {
    const profile = await siteArtistProfile(context);
    if (!profile?.techRider) return null;
    if (profile.techRider === SAMPLE_FILE_HREF) return { href: SAMPLE_FILE_HREF, about: SAMPLE_FILE_ABOUT };
    const file = (await loadArtistMedia(context.db, context.artistId, [profile.techRider])).get(profile.techRider);
    return file?.kind === "file" ? { href: mediaUrl(file.id, "original", file.fileVersion), about: fileAbout(file) } : null;
  },
  classNames: [
    { selector: ".c-tech-rider", description: "Tech rider: the paragraph holding the download link" },
    { selector: ".c-tech-rider__about", description: "Tech rider: the file's type and size, in its link" },
  ],
  css: `.c-tech-rider {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}`,
  render: TechRider,
});

const bookingSchema = z.object({ heading });
type BookingProps = z.infer<typeof bookingSchema>;

/** Who to contact to book the Artist, from its profile, with email and phone links. */
export function BookingContact({ heading, data }: BookingProps & { data: ArtistProfile["booking"] | null }) {
  if (!data || (!data.name && !data.email && !data.phone)) return null;
  return (
    <section className="c-booking-contact" aria-label={heading ? undefined : "Booking"}>
      {heading ? <h2 className="c-booking-contact__heading">{heading}</h2> : null}
      <address className="c-booking-contact__contact">
        {data.name ? <p className="c-booking-contact__name">{data.name}</p> : null}
        {data.email ? (
          <p>
            <a href={`mailto:${data.email}`}>{data.email}</a>
          </p>
        ) : null}
        {data.phone ? (
          <p>
            <a href={`tel:${data.phone.replace(/[^\d+]/g, "")}`}>{data.phone}</a>
          </p>
        ) : null}
      </address>
    </section>
  );
}

export const bookingContactComponent = defineComponent<BookingProps, ArtistProfile["booking"] | null>({
  type: "booking-contact",
  name: "Booking contact",
  description: "Who to contact to book the Artist, with email and phone, from its profile. For EPK pages.",
  schema: bookingSchema,
  defaults: { heading: "Booking" },
  fields: [headingField],
  load: async (_, context) => (await siteArtistProfile(context))?.booking ?? null,
  classNames: [
    { selector: ".c-booking-contact", description: "Booking contact: the whole block" },
    { selector: ".c-booking-contact__heading", description: "Booking contact: its heading" },
    { selector: ".c-booking-contact__contact", description: "Booking contact: the name, email and phone" },
    { selector: ".c-booking-contact__name", description: "Booking contact: who to contact" },
  ],
  css: `.c-booking-contact {
  max-width: 70ch;
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-booking-contact__contact {
  font-style: normal;
}
.c-booking-contact__contact a {
  display: inline-block;
  padding-block: var(--bc-space-1);
}`,
  render: BookingContact,
});
