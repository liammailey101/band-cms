import { z } from "zod";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { RELEASE_TYPE_GROUPS, RELEASE_TYPE_LABELS, STREAMING_SERVICE_LABELS } from "../content/release-names";
import { discography, latestRelease, nextRelease, type SiteRelease } from "../content/releases-public";
import { songsForTitles } from "../content/songs-public";
import { fillUrlPattern } from "../content/url-pattern";
import { releaseType, STREAMING_SERVICES, type ReleaseType } from "../db/schema";
import { loadArtistMedia } from "../media/media";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { resolveMedia, type ResolvedMedia } from "./media";
import { RichTextBlocks } from "./rich-text";

/**
 * Release Components: the discography grid and latest release banner, which
 * list the Artist's published Releases; the streaming links, which show the
 * Release of a release Detail layout or else the latest one; and the parts of
 * the release Detail layout.
 */

const RELEASE_TYPES = releaseType.enumValues;

/** A Release as a Site shows it: with its address on this Site (when it has a release Detail layout), its artwork, and whether it is out yet. */
export type ListedRelease = SiteRelease & { href: string | null; cover: ResolvedMedia | null; upcoming: boolean };

function today(context: ComponentContext) {
  return isoSiteDate(context.now);
}

async function listed(found: SiteRelease[], context: ComponentContext): Promise<ListedRelease[]> {
  const pattern = context.detailPatterns.release;
  const artwork = await loadArtistMedia(
    context.db,
    context.artistId,
    found.map((r) => r.artwork).filter((id): id is string => !!id),
  );
  const day = today(context);
  return found.map((release) => {
    const image = release.artwork ? artwork.get(release.artwork) : undefined;
    return {
      ...release,
      href: pattern ? fillUrlPattern(pattern, { slug: release.slug, date: middayOf(release.releaseDate) }) : null,
      cover: image?.kind === "image" ? resolveMedia(image) : null,
      upcoming: release.releaseDate > day,
    };
  });
}

/** The address on this Site of each title's Song (src/content/song-titles.ts), in order; null where it has none or the Site has no Song layout. */
async function songHrefsFor(context: ComponentContext, titles: string[]): Promise<(string | null)[]> {
  const pattern = context.detailPatterns.song;
  if (!pattern) return titles.map(() => null);
  const found = await songsForTitles(context.db, context.artistId, titles);
  return titles.map((title) => {
    const song = found.get(title);
    return song ? fillUrlPattern(pattern, { slug: song.slug }) : null;
  });
}

/** Where "Listen" goes: the smart link where set, else the first streaming service it is on. */
export function listenLink(release: SiteRelease) {
  return release.smartLink ?? STREAMING_SERVICES.map((s) => release.streamingLinks[s]).find(Boolean) ?? null;
}


function ReleaseDate({ release, upcoming }: { release: SiteRelease; upcoming: boolean }) {
  return (
    <>
      {upcoming ? "Out " : ""}
      <time dateTime={release.releaseDate}>{formatSiteDay(release.releaseDate)}</time>
    </>
  );
}

/**
 * The main button for a Release: Pre-save (to its pre-save link) before it is
 * out, Listen after. `href` defaults to the Listen link; the streaming links
 * pass the smart link only, as they list each service themselves. Names the
 * Release for screen reader users.
 */
function MainButton({ release, upcoming, className, listen = listenLink(release) }: {
  release: SiteRelease;
  upcoming: boolean;
  className: string;
  listen?: string | null;
}) {
  const href = upcoming ? release.preSaveLink : listen;
  if (!href) return null;
  return (
    <a className={`bc-button ${className}`} href={href}>
      {upcoming ? "Pre-save" : "Listen"}
      <span className="bc-visually-hidden">{` to ${release.title}`}</span>
    </a>
  );
}

function Artwork({ cover, className, sizes }: { cover: ResolvedMedia | null; className: string; sizes: string }) {
  if (!cover) return null;
  return (
    // Decorative where shown beside the Release's title, which says what it is.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={cover.src}
      srcSet={cover.srcSet}
      sizes={sizes}
      alt=""
      width={cover.width ?? undefined}
      height={cover.height ?? undefined}
      loading="lazy"
      decoding="async"
    />
  );
}

const typeFilterSchema = z.enum(["", ...RELEASE_TYPES]);

const discographySchema = z.object({
  heading: z.string().trim().max(200),
  type: typeFilterSchema,
  groupByType: z.boolean(),
  showTypeFilter: z.boolean(),
});
type DiscographyProps = z.infer<typeof discographySchema>;
type DiscographyData = {
  releases: ListedRelease[];
  /** The types the Artist has Releases of, for the visitor filter. */
  types: ReleaseType[];
  /** The type a visitor chose (`?type=single`), or null. */
  chosen: ReleaseType | null;
  basePath: string;
};

/** Reads the visitor's type filter from the address: `?type=single`. Anything else is ignored. */
export function typeFilterFrom(query: URLSearchParams): ReleaseType | null {
  const type = query.get("type") ?? "";
  return (RELEASE_TYPES as readonly string[]).includes(type) ? (type as ReleaseType) : null;
}

function DiscographyItem({ release, headingLevel }: { release: ListedRelease; headingLevel: 2 | 3 | 4 }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <li className="c-release-discography__item">
      <Artwork cover={release.cover} className="c-release-discography__artwork" sizes="(min-width: 40rem) 15rem, 50vw" />
      <Heading className="c-release-discography__title">{release.href ? <a href={release.href}>{release.title}</a> : release.title}</Heading>
      <p className="c-release-discography__meta">
        {`${RELEASE_TYPE_LABELS[release.type]}, `}
        {release.upcoming ? <ReleaseDate release={release} upcoming /> : <time dateTime={release.releaseDate}>{release.releaseDate.slice(0, 4)}</time>}
      </p>
    </li>
  );
}

/** The discography grid: the Artist's Releases, newest first, optionally of one type, grouped by type, or filtered by visitors. */
export function ReleaseDiscography({ heading, groupByType, showTypeFilter, type, data }: DiscographyProps & { data: DiscographyData }) {
  const level = heading ? 3 : 2;
  const groups = groupByType
    ? RELEASE_TYPES.map((t) => ({ type: t, releases: data.releases.filter((r) => r.type === t) })).filter((g) => g.releases.length > 0)
    : [{ type: null, releases: data.releases }];
  return (
    <section className="c-release-discography" aria-label={heading ? undefined : "Discography"}>
      {heading ? <h2 className="c-release-discography__heading">{heading}</h2> : null}
      {showTypeFilter && !type && data.types.length > 1 ? (
        <nav className="c-release-discography__filter" aria-label="Show releases of one kind">
          <ul>
            <li>
              <a href={data.basePath} aria-current={data.chosen ? undefined : "page"}>
                All
              </a>
            </li>
            {data.types.map((t) => (
              <li key={t}>
                <a href={`${data.basePath}?type=${t}`} aria-current={data.chosen === t ? "page" : undefined}>
                  {RELEASE_TYPE_GROUPS[t]}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {data.releases.length === 0 ? <p className="c-release-discography__empty">No releases yet.</p> : null}
      {groups.map((group) =>
        group.type ? (
          <section key={group.type} className="c-release-discography__group" aria-label={RELEASE_TYPE_GROUPS[group.type]}>
            {level === 3 ? (
              <h3 className="c-release-discography__group-heading">{RELEASE_TYPE_GROUPS[group.type]}</h3>
            ) : (
              <h2 className="c-release-discography__group-heading">{RELEASE_TYPE_GROUPS[group.type]}</h2>
            )}
            <ul className="c-release-discography__items">
              {group.releases.map((release) => (
                <DiscographyItem key={release.id} release={release} headingLevel={level === 3 ? 4 : 3} />
              ))}
            </ul>
          </section>
        ) : group.releases.length > 0 ? (
          <ul key="all" className="c-release-discography__items">
            {group.releases.map((release) => (
              <DiscographyItem key={release.id} release={release} headingLevel={level} />
            ))}
          </ul>
        ) : null,
      )}
    </section>
  );
}

const TYPE_OPTIONS = [{ value: "", label: "Every kind" }, ...RELEASE_TYPES.map((t) => ({ value: t, label: `${RELEASE_TYPE_GROUPS[t]} only` }))];

export const releaseDiscographyComponent = defineComponent<DiscographyProps, DiscographyData>({
  type: "release-discography",
  name: "Discography grid",
  description: "The Artist's Releases with artwork, newest first; can show one kind, group by kind, or let visitors filter.",
  schema: discographySchema,
  defaults: { heading: "Discography", type: "", groupByType: true, showTypeFilter: false },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "type", label: "Releases to show", kind: "select", options: TYPE_OPTIONS },
    { name: "groupByType", label: "Group by kind (albums, EPs, singles...)", kind: "checkbox" },
    { name: "showTypeFilter", label: "Let visitors pick a kind", kind: "checkbox", hint: "Only when showing every kind." },
  ],
  async load({ type, showTypeFilter }, context) {
    const chosen = !type && showTypeFilter ? typeFilterFrom(context.query) : null;
    const all = await discography(context.db, context.artistId, type ? { type } : {});
    const types = RELEASE_TYPES.filter((t) => all.some((r) => r.type === t));
    return {
      releases: await listed(chosen ? all.filter((r) => r.type === chosen) : all, context),
      types,
      chosen,
      basePath: context.basePath,
    };
  },
  classNames: [
    { selector: ".c-release-discography", description: "Discography grid: the whole block" },
    { selector: ".c-release-discography__heading", description: "Discography grid: its heading" },
    { selector: ".c-release-discography__filter", description: "Discography grid: the visitor's choice of kind" },
    { selector: ".c-release-discography__group", description: "Discography grid: one kind's Releases, when grouped" },
    { selector: ".c-release-discography__group-heading", description: "Discography grid: a group's heading, such as Albums" },
    { selector: ".c-release-discography__items", description: "Discography grid: the grid of Releases" },
    { selector: ".c-release-discography__item", description: "Discography grid: one Release" },
    { selector: ".c-release-discography__artwork", description: "Discography grid: a Release's artwork" },
    { selector: ".c-release-discography__title", description: "Discography grid: its title, linking to the Release" },
    { selector: ".c-release-discography__meta", description: "Discography grid: its kind and year (or release date, when still to come)" },
    { selector: ".c-release-discography__empty", description: "Discography grid: shown when there are no Releases" },
  ],
  css: `.c-release-discography {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-discography__heading, .c-release-discography__group-heading {
  margin-block-end: var(--bc-space-3);
}
.c-release-discography__group {
  margin-block-end: var(--bc-space-4);
}
.c-release-discography__filter ul {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-2);
  margin-block-end: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-release-discography__filter a {
  display: inline-block;
  min-height: 2.75rem;
  padding: var(--bc-space-1) var(--bc-space-2);
}
.c-release-discography__filter a[aria-current] {
  font-weight: 700;
}
.c-release-discography__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-release-discography__artwork {
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  object-fit: cover;
  margin-block-end: var(--bc-space-1);
}
.c-release-discography__meta {
  color: var(--bc-color-muted-text);
}`,
  render: ReleaseDiscography,
});

const latestSchema = z.object({ heading: z.string().trim().max(200), includeUpcoming: z.boolean(), showArtwork: z.boolean() });
type LatestProps = z.infer<typeof latestSchema>;

/** The latest release banner: the newest Release out (or the next one coming, with its pre-save link), with a Listen button. */
export function ReleaseLatest({ heading, showArtwork, data }: LatestProps & { data: ListedRelease | null }) {
  if (!data) return null;
  return (
    <section className="c-release-latest" aria-label={heading || (data.upcoming ? "Coming soon" : "Latest release")}>
      {showArtwork ? <Artwork cover={data.cover} className="c-release-latest__artwork" sizes="(min-width: 40rem) 20rem, 100vw" /> : null}
      <div className="c-release-latest__text">
        {heading ? <p className="c-release-latest__heading">{heading}</p> : null}
        <p className="c-release-latest__title">{data.href ? <a href={data.href}>{data.title}</a> : data.title}</p>
        <p className="c-release-latest__meta">
          {`${RELEASE_TYPE_LABELS[data.type]}, `}
          <ReleaseDate release={data} upcoming={data.upcoming} />
        </p>
        <MainButton release={data} upcoming={data.upcoming} className="c-release-latest__button" />
      </div>
    </section>
  );
}

export const releaseLatestComponent = defineComponent<LatestProps, ListedRelease | null>({
  type: "release-latest",
  name: "Latest release banner",
  description: "The newest Release with its artwork and a Listen button (the smart link where set); can show the next one coming instead, with Pre-save.",
  schema: latestSchema,
  defaults: { heading: "Latest release", includeUpcoming: false, showArtwork: true },
  fields: [
    { name: "heading", label: "Label", kind: "text", hint: "Optional, such as Latest release or Out now." },
    { name: "includeUpcoming", label: "Show the next Release coming, when one is announced", kind: "checkbox" },
    { name: "showArtwork", label: "Show artwork", kind: "checkbox" },
  ],
  async load({ includeUpcoming }, context) {
    const day = today(context);
    const release = (includeUpcoming ? await nextRelease(context.db, context.artistId, day) : null) ?? (await latestRelease(context.db, context.artistId, day));
    return release ? (await listed([release], context))[0] : null;
  },
  classNames: [
    { selector: ".c-release-latest", description: "Latest release banner: the whole banner" },
    { selector: ".c-release-latest__artwork", description: "Latest release banner: the artwork" },
    { selector: ".c-release-latest__text", description: "Latest release banner: everything beside the artwork" },
    { selector: ".c-release-latest__heading", description: "Latest release banner: its label" },
    { selector: ".c-release-latest__title", description: "Latest release banner: the title, linking to the Release" },
    { selector: ".c-release-latest__meta", description: "Latest release banner: its kind and release date" },
    { selector: ".c-release-latest__button", description: "Latest release banner: the Listen (or Pre-save) button" },
  ],
  css: `.c-release-latest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-3);
  padding: var(--bc-space-3);
  background: var(--bc-color-surface);
}
.c-release-latest__artwork {
  width: min(20rem, 100%);
  height: auto;
  aspect-ratio: 1;
  object-fit: cover;
}
.c-release-latest__heading {
  font-weight: 700;
  text-transform: uppercase;
}
.c-release-latest__title {
  font-family: var(--bc-font-heading);
  font-weight: 700;
}
.c-release-latest__meta {
  margin-block-end: var(--bc-space-2);
  color: var(--bc-color-muted-text);
}`,
  render: ReleaseLatest,
});

/** The Release a release Detail layout is showing, if any. */
function shownRelease(context: ComponentContext) {
  return context.detail?.type === "release" ? context.detail.release : null;
}

const linksSchema = z.object({ heading: z.string().trim().max(200), showServices: z.boolean(), showBuyLinks: z.boolean() });
type LinksProps = z.infer<typeof linksSchema>;

/**
 * Streaming and buy links: a Listen button to the smart link where set (or
 * Pre-save before release day), then each streaming service and where to buy.
 */
export function ReleaseLinks({ heading, showServices, showBuyLinks, data }: LinksProps & { data: ListedRelease | null }) {
  if (!data) return null;
  const services = STREAMING_SERVICES.filter((s) => data.streamingLinks[s]);
  const listServices = services.length > 0 && (showServices || !data.smartLink);
  const buy = showBuyLinks ? data.buyLinks : [];
  const hasMain = data.upcoming ? !!data.preSaveLink : !!data.smartLink;
  if (!hasMain && !listServices && buy.length === 0) return null;
  return (
    <section className="c-release-links" aria-label={heading ? undefined : `Listen to ${data.title}`}>
      {heading ? <h2 className="c-release-links__heading">{heading}</h2> : null}
      <MainButton release={data} upcoming={data.upcoming} listen={data.smartLink} className="c-release-links__main" />
      {listServices ? (
        <ul className="c-release-links__services">
          {services.map((service) => (
            <li key={service}>
              <a href={data.streamingLinks[service]} className={`c-release-links__service c-release-links__service--${service}`}>
                {STREAMING_SERVICE_LABELS[service]}
                <span className="bc-visually-hidden">{`: ${data.title}`}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {buy.length > 0 ? (
        <ul className="c-release-links__buy">
          {buy.map((link, i) => (
            <li key={i}>
              <a href={link.url}>{link.label}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

export const releaseLinksComponent = defineComponent<LinksProps, ListedRelease | null>({
  type: "release-links",
  name: "Streaming links",
  description: "Listen (the smart link where set), each streaming service and where to buy. On a Release layout, for that Release; elsewhere, the latest one out.",
  schema: linksSchema,
  defaults: { heading: "", showServices: true, showBuyLinks: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as Listen." },
    { name: "showServices", label: "List each streaming service", kind: "checkbox", hint: "Always listed when there is no smart link." },
    { name: "showBuyLinks", label: "Show where to buy", kind: "checkbox" },
  ],
  async load(_, context) {
    const release = shownRelease(context) ?? (await latestRelease(context.db, context.artistId, today(context)));
    return release ? (await listed([release], context))[0] : null;
  },
  classNames: [
    { selector: ".c-release-links", description: "Streaming links: the whole block" },
    { selector: ".c-release-links__heading", description: "Streaming links: its heading" },
    { selector: ".c-release-links__main", description: "Streaming links: the Listen (smart link) or Pre-save (pre-save link) button" },
    { selector: ".c-release-links__services", description: "Streaming links: the list of services" },
    { selector: ".c-release-links__service", description: "Streaming links: one service's link" },
    { selector: ".c-release-links__service--spotify, .c-release-links__service--bandcamp", description: "Streaming links: one service (also --apple-music, --youtube-music, --amazon-music, --tidal, --deezer, --soundcloud)" },
    { selector: ".c-release-links__buy", description: "Streaming links: where to buy" },
  ],
  css: `.c-release-links {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-links__heading {
  margin-block-end: var(--bc-space-2);
}
.c-release-links__services, .c-release-links__buy {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1) var(--bc-space-3);
  margin-block-start: var(--bc-space-2);
  padding: 0;
  list-style: none;
}
.c-release-links__services a, .c-release-links__buy a {
  display: inline-block;
  min-height: 2.75rem;
  padding-block: var(--bc-space-1);
}`,
  render: ReleaseLinks,
});

const headerSchema = z.object({ showLabel: z.boolean() });
type HeaderProps = z.infer<typeof headerSchema>;

/** The Release's title as the Page's main heading, with its kind, date and label. */
export function ReleaseHeader({ showLabel, data }: HeaderProps & { data: { release: SiteRelease; upcoming: boolean } | null }) {
  if (!data) return null;
  const { release, upcoming } = data;
  return (
    <header className="c-release-header">
      <h1>{release.title}</h1>
      <p className="c-release-header__meta">
        {`${RELEASE_TYPE_LABELS[release.type]}, `}
        <ReleaseDate release={release} upcoming={upcoming} />
      </p>
      {showLabel && release.label ? <p className="c-release-header__label">{release.label}</p> : null}
    </header>
  );
}

export const releaseHeaderComponent = defineComponent<HeaderProps, { release: SiteRelease; upcoming: boolean } | null>({
  type: "release-header",
  name: "Release: title and date",
  description: "The Release's title, kind, release date and label.",
  detailOf: "release",
  schema: headerSchema,
  defaults: { showLabel: true },
  fields: [{ name: "showLabel", label: "Show the record label", kind: "checkbox" }],
  load: async (_, context) => {
    const release = shownRelease(context);
    return release ? { release, upcoming: release.releaseDate > today(context) } : null;
  },
  classNames: [
    { selector: ".c-release-header", description: "Release title and date (Detail layout): the whole header" },
    { selector: ".c-release-header h1", description: "Release title and date: the title" },
    { selector: ".c-release-header__meta", description: "Release title and date: its kind and release date" },
    { selector: ".c-release-header__label", description: "Release title and date: the record label" },
  ],
  css: `.c-release-header {
  max-width: 70ch;
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-release-header__meta {
  margin-block-start: var(--bc-space-1);
  font-weight: 700;
}
.c-release-header__label {
  color: var(--bc-color-muted-text);
}`,
  render: ReleaseHeader,
});

const artworkSchema = z.object({ width: z.enum(["content", "half"]) });
type ArtworkProps = z.infer<typeof artworkSchema>;
const ARTWORK_SIZES = { content: "(min-width: 70ch) 70ch, 100vw", half: "(min-width: 70ch) 35ch, 100vw" } as const;

/** The Release's artwork, described by its alt text from the media library. */
export function ReleaseArtwork({ width, data }: ArtworkProps & { data: ResolvedMedia | null }) {
  if (!data) return null;
  return (
    <figure className={`c-release-artwork c-release-artwork--${width}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={data.src}
        srcSet={data.srcSet}
        sizes={ARTWORK_SIZES[width]}
        alt={data.alt ?? ""}
        width={data.width ?? undefined}
        height={data.height ?? undefined}
        decoding="async"
      />
    </figure>
  );
}

export const releaseArtworkComponent = defineComponent<ArtworkProps, ResolvedMedia | null>({
  type: "release-artwork",
  name: "Release: artwork",
  description: "The Release's artwork, if it has some.",
  detailOf: "release",
  schema: artworkSchema,
  defaults: { width: "half" },
  fields: [
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "half", label: "Half the text width" },
        { value: "content", label: "Text width" },
      ],
    },
  ],
  async load(_, context) {
    const id = shownRelease(context)?.artwork;
    if (!id) return null;
    const artwork = (await loadArtistMedia(context.db, context.artistId, [id])).get(id);
    return artwork?.kind === "image" ? resolveMedia(artwork) : null;
  },
  classNames: [
    { selector: ".c-release-artwork", description: "Release artwork (Detail layout): the figure holding it" },
    { selector: ".c-release-artwork--half, .c-release-artwork--content", description: "Release artwork: its width setting" },
    { selector: ".c-release-artwork img", description: "Release artwork: the image itself" },
  ],
  css: `.c-release-artwork {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-artwork--half img {
  width: min(35ch, 100%);
}
.c-release-artwork img {
  height: auto;
}`,
  render: ReleaseArtwork,
});

const tracklistSchema = z.object({ heading: z.string().trim().max(200), showLyrics: z.boolean() });
type TracklistProps = z.infer<typeof tracklistSchema>;

/** A Release with, for each track in order, the address of its Song's page on this Site (null when it has none). */
type TracklistData = { release: SiteRelease; songHrefs: (string | null)[] } | null;

/** The tracklist in running order, each with its length, linking to its Song's page where it has one, and its lyrics to open where given. */
export function ReleaseTracklist({ heading, showLyrics, data }: TracklistProps & { data: TracklistData }) {
  if (!data || data.release.tracks.length === 0) return null;
  const { release, songHrefs } = data;
  return (
    <section className="c-release-tracklist" aria-label={heading ? undefined : "Tracklist"}>
      {heading ? <h2>{heading}</h2> : null}
      <ol className="c-release-tracklist__tracks">
        {release.tracks.map((track, i) => (
          <li key={i} className="c-release-tracklist__track">
            <span className="c-release-tracklist__title">{songHrefs[i] ? <a href={songHrefs[i]}>{track.title}</a> : track.title}</span>
            {track.length ? (
              <span className="c-release-tracklist__length">
                <span className="bc-visually-hidden">, length </span>
                {track.length}
              </span>
            ) : null}
            {showLyrics && track.lyrics ? (
              <details className="c-release-tracklist__lyrics">
                <summary>
                  Lyrics<span className="bc-visually-hidden">{` for ${track.title}`}</span>
                </summary>
                <p>{track.lyrics}</p>
              </details>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

export const releaseTracklistComponent = defineComponent<TracklistProps, TracklistData>({
  type: "release-tracklist",
  name: "Release: tracklist",
  description: "The tracks in running order, with lengths and lyrics; each links to its Song's page when the Site has a Song layout.",
  detailOf: "release",
  schema: tracklistSchema,
  defaults: { heading: "Tracklist", showLyrics: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "showLyrics", label: "Show lyrics (visitors open them one track at a time)", kind: "checkbox" },
  ],
  async load(_, context) {
    const release = shownRelease(context);
    if (!release) return null;
    return { release, songHrefs: await songHrefsFor(context, release.tracks.map((t) => t.title)) };
  },
  classNames: [
    { selector: ".c-release-tracklist", description: "Release tracklist (Detail layout): the whole block" },
    { selector: ".c-release-tracklist h2", description: "Release tracklist: its heading" },
    { selector: ".c-release-tracklist__tracks", description: "Release tracklist: the numbered tracks" },
    { selector: ".c-release-tracklist__track", description: "Release tracklist: one track" },
    { selector: ".c-release-tracklist__title", description: "Release tracklist: a track's title, linking to its Song" },
    { selector: ".c-release-tracklist__length", description: "Release tracklist: a track's length" },
    { selector: ".c-release-tracklist__lyrics", description: "Release tracklist: a track's lyrics, opened by the visitor" },
  ],
  css: `.c-release-tracklist {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-tracklist h2 {
  margin-block-end: var(--bc-space-1);
}
.c-release-tracklist__tracks {
  padding-inline-start: var(--bc-space-4);
}
.c-release-tracklist__track {
  padding-block: var(--bc-space-1);
}
.c-release-tracklist__length {
  margin-inline-start: var(--bc-space-2);
  color: var(--bc-color-muted-text);
}
.c-release-tracklist__lyrics summary {
  cursor: pointer;
  min-height: 2.75rem;
  padding-block: var(--bc-space-1);
}
.c-release-tracklist__lyrics p {
  white-space: pre-line;
}`,
  render: ReleaseTracklist,
});

const storySchema = z.object({ heading: z.string().trim().max(200) });
type StoryProps = z.infer<typeof storySchema>;

/** The story behind the Release. Headings in it start below the Page's own. */
export function ReleaseStory({ heading, data }: StoryProps & { data: SiteRelease | null }) {
  if (!data || data.story.length === 0) return null;
  const shift = heading ? 3 : 2;
  return (
    <section className="c-release-story" aria-label={heading ? undefined : "The story"}>
      {heading ? <h2>{heading}</h2> : null}
      <RichTextBlocks blocks={data.story.map((b) => (b.type === "heading" && b.level < shift ? { ...b, level: shift as 2 | 3 } : b))} />
    </section>
  );
}

export const releaseStoryComponent = defineComponent<StoryProps, SiteRelease | null>({
  type: "release-story",
  name: "Release: story",
  description: "The story behind the Release.",
  detailOf: "release",
  schema: storySchema,
  defaults: { heading: "" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional, such as The story." }],
  load: async (_, context) => shownRelease(context),
  classNames: [
    { selector: ".c-release-story", description: "Release story (Detail layout): the whole text" },
    { selector: ".c-release-story h2", description: "Release story: its heading, and headings in the text" },
  ],
  css: `.c-release-story {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-story > * + * {
  margin-block-start: var(--bc-space-2);
}`,
  render: ReleaseStory,
});

const creditsSchema = z.object({ heading: z.string().trim().max(200) });
type CreditsProps = z.infer<typeof creditsSchema>;

/** Who played on and made the Release, then any other credits. */
export function ReleaseCredits({ heading, data }: CreditsProps & { data: SiteRelease | null }) {
  if (!data || (data.personnel.length === 0 && !data.credits)) return null;
  return (
    <section className="c-release-credits" aria-label={heading ? undefined : "Credits"}>
      {heading ? <h2>{heading}</h2> : null}
      {data.personnel.length > 0 ? (
        <dl className="c-release-credits__personnel">
          {data.personnel.map((person, i) => (
            <div key={i}>
              <dt>{person.name}</dt>
              <dd>{person.role}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {data.credits ? <p className="c-release-credits__text">{data.credits}</p> : null}
    </section>
  );
}

export const releaseCreditsComponent = defineComponent<CreditsProps, SiteRelease | null>({
  type: "release-credits",
  name: "Release: credits and personnel",
  description: "Who played what, and the other credits.",
  detailOf: "release",
  schema: creditsSchema,
  defaults: { heading: "Credits" },
  fields: [{ name: "heading", label: "Heading", kind: "text", hint: "Optional." }],
  load: async (_, context) => shownRelease(context),
  classNames: [
    { selector: ".c-release-credits", description: "Release credits (Detail layout): the whole block" },
    { selector: ".c-release-credits h2", description: "Release credits: its heading" },
    { selector: ".c-release-credits__personnel", description: "Release credits: the people and their roles" },
    { selector: ".c-release-credits__personnel dt", description: "Release credits: a person's name" },
    { selector: ".c-release-credits__personnel dd", description: "Release credits: their role" },
    { selector: ".c-release-credits__text", description: "Release credits: the other credits" },
  ],
  css: `.c-release-credits {
  max-width: 70ch;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}
.c-release-credits h2 {
  margin-block-end: var(--bc-space-1);
}
.c-release-credits__personnel div {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--bc-space-1);
}
.c-release-credits__personnel dt {
  font-weight: 700;
}
.c-release-credits__personnel dd {
  margin: 0;
}
.c-release-credits__text {
  margin-block-start: var(--bc-space-2);
  white-space: pre-line;
  color: var(--bc-color-muted-text);
}`,
  render: ReleaseCredits,
});
