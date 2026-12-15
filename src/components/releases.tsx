import { z } from "zod";
import { artistNameOf } from "../content/artist-profile";
import { jsonLdScript } from "../content/json-ld";
import { releaseAlbum } from "../content/release-structured-data";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { parseReleaseTypeLines, RELEASE_TYPE_GROUPS, RELEASE_TYPE_LABELS, releaseTypeName, STREAMING_SERVICE_LABELS } from "../content/release-names";
import { discography, EXAMPLE_RELEASE, latestRelease, nextRelease, type SiteRelease } from "../content/releases-public";
import { songsForTitles } from "../content/songs-public";
import { songHref } from "./songs";
import { fillUrlPattern } from "../content/url-pattern";
import { releaseType, STREAMING_SERVICES, type ReleaseTrack, type ReleaseType } from "../db/schema";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { focusStyle, resolveMedia, type MediaLookup, type ResolvedMedia } from "./media";
import { RichTextBlocks, underHeading } from "./rich-text";
import { moreLinkSchema } from "./site-links";
import { brandIconPath } from "./brand-icons";
import { streamingPlayer } from "./embeds";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";
import { ReleasePlayers, type ReleasePlayer } from "./release-players";
import { TrackPlayButton } from "./track-play-button";
import { playableTracks } from "../content/track-audio-public";
import type { QueueTrack } from "./audio-queue";
import { clickPing } from "../analytics/actions";
import { loadListMedia, MOST_SAMPLES, sampleReleases, showSamples } from "../content/sample-content";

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
  const artwork = await loadListMedia(context, found.map((r) => r.artwork).filter((id): id is string => !!id));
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
    <a className={`bc-button ${className}`} href={href} ping={upcoming ? undefined : clickPing("listen-click")}>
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
      style={focusStyle(cover)}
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

/** Lines of "type | names", each type a Release type, as `parseReleaseTypeLines` reads them. */
const typeLinesSchema = (names: number) =>
  z
    .string()
    .trim()
    .max(2000)
    .refine((text) => parseReleaseTypeLines(text, names) !== null, `Start each line with a kind (${RELEASE_TYPES.join(", ")}), each once.`)
    .default("");

const discographySchema = z.object({
  heading: z.string().trim().max(200),
  type: typeFilterSchema,
  groupByType: z.boolean(),
  showTypeFilter: z.boolean(),
  layout: z.enum(["grid", "compact", "text"]).default("grid"),
  groups: typeLinesSchema(2),
  emptyText: z.string().trim().max(200).default(""),
  moreLink: moreLinkSchema.default(""),
  moreLabel: z.string().trim().max(60).default(""),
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

/** The groups a discography shows, in order: the Designer's (`groups` lines: kind, heading, one Release's name), then any other kinds as usual. */
function discographyGroups(groups: string) {
  const chosen = parseReleaseTypeLines(groups, 2) ?? [];
  return [
    ...chosen.map(({ type, names: [heading, name] }) => ({ type, heading: heading || RELEASE_TYPE_GROUPS[type], name: name || RELEASE_TYPE_LABELS[type] })),
    ...RELEASE_TYPES.filter((t) => !chosen.some((c) => c.type === t)).map((type) => ({ type, heading: RELEASE_TYPE_GROUPS[type], name: RELEASE_TYPE_LABELS[type] })),
  ];
}

/** One line of a Release's kind, year (or release date, when still to come) and label: "Studio Album · 1979 · Sire". */
function ReleaseMetaLine({ release, upcoming, typeName, showLabel = true }: { release: SiteRelease; upcoming: boolean; typeName: string; showLabel?: boolean }) {
  return (
    <>
      {`${typeName} · `}
      {upcoming ? <ReleaseDate release={release} upcoming /> : <time dateTime={release.releaseDate}>{release.releaseDate.slice(0, 4)}</time>}
      {showLabel && release.label ? ` · ${release.label}` : null}
    </>
  );
}

/** Compact and text layouts: one line of kind, year and label above the title, with small artwork beside them (compact) or none (text). */
function LineItem({ release, headingLevel, typeName, showArtwork }: { release: ListedRelease; headingLevel: 2 | 3 | 4; typeName: string; showArtwork: boolean }) {
  const Heading = `h${headingLevel}` as const;
  return (
    <li className="c-release-discography__item">
      {showArtwork ? <Artwork cover={release.cover} className="c-release-discography__artwork" sizes="8rem" /> : null}
      <div className="c-release-discography__text">
        <p className="c-release-discography__meta">
          <ReleaseMetaLine release={release} upcoming={release.upcoming} typeName={typeName} />
        </p>
        <Heading className="c-release-discography__title">{release.href ? <a href={release.href}>{release.title}</a> : release.title}</Heading>
      </div>
    </li>
  );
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
export function ReleaseDiscography({ heading, groupByType, showTypeFilter, type, layout, groups: groupLines, emptyText, moreLink, moreLabel, data }: DiscographyProps & { data: DiscographyData }) {
  const level = heading ? 3 : 2;
  const kinds = discographyGroups(groupLines);
  const groups = groupByType
    ? kinds.map((kind) => ({ ...kind, releases: data.releases.filter((r) => r.type === kind.type) })).filter((g) => g.releases.length > 0)
    : [{ type: null, heading: "", name: "", releases: data.releases }];
  const item = (release: ListedRelease, headingLevel: 2 | 3 | 4) =>
    layout === "grid" ? (
      <DiscographyItem key={release.id} release={release} headingLevel={headingLevel} />
    ) : (
      <LineItem key={release.id} release={release} headingLevel={headingLevel} typeName={kinds.find((k) => k.type === release.type)!.name} showArtwork={layout === "compact"} />
    );
  return (
    <section className={`c-release-discography c-release-discography--${layout}`} aria-label={heading ? undefined : "Discography"}>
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
      {data.releases.length === 0 ? <p className="c-release-discography__empty">{emptyText || "No releases yet."}</p> : null}
      {groups.map((group) =>
        group.type ? (
          <section key={group.type} className="c-release-discography__group" aria-label={group.heading}>
            {level === 3 ? <h3 className="c-release-discography__group-heading">{group.heading}</h3> : <h2 className="c-release-discography__group-heading">{group.heading}</h2>}
            <ul className="c-release-discography__items">{group.releases.map((release) => item(release, level === 3 ? 4 : 3))}</ul>
          </section>
        ) : group.releases.length > 0 ? (
          <ul key="all" className="c-release-discography__items">
            {group.releases.map((release) => item(release, level))}
          </ul>
        ) : null,
      )}
      {moreLink ? (
        <p className="c-release-discography__more">
          <a href={moreLink}>
            {moreLabel || "More"}
            <span aria-hidden="true"> →</span>
          </a>
        </p>
      ) : null}
    </section>
  );
}

const TYPE_OPTIONS = [{ value: "", label: "Every kind" }, ...RELEASE_TYPES.map((t) => ({ value: t, label: `${RELEASE_TYPE_GROUPS[t]} only` }))];

export const releaseDiscographyComponent = defineComponent<DiscographyProps, DiscographyData>({
  type: "release-discography",
  name: "Discography grid",
  description: "The Artist's Releases with artwork, newest first; can show one kind, group by kind, or let visitors filter.",
  schema: discographySchema,
  defaults: { heading: "Discography", type: "", groupByType: true, showTypeFilter: false, layout: "grid", groups: "", emptyText: "", moreLink: "", moreLabel: "" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "type", label: "Releases to show", kind: "select", options: TYPE_OPTIONS },
    { name: "groupByType", label: "Group by kind (albums, EPs, singles...)", kind: "checkbox" },
    {
      name: "groups",
      label: "Kinds' order and names",
      kind: "textarea",
      hint: `Optional, one kind a line, in the order to show them: the kind (${RELEASE_TYPES.join(", ")}), its group's heading and what one is called, such as "album | Studio Albums | Studio Album". Kinds not listed follow, with their usual names.`,
    },
    { name: "showTypeFilter", label: "Let visitors pick a kind", kind: "checkbox", hint: "Only when showing every kind." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "grid", label: "Grid: large artwork, title, kind and year" },
        { value: "compact", label: "Compact: small artwork beside kind, year, label and title" },
        { value: "text", label: "Text: kind, year, label and title, one to a line, no artwork" },
      ],
    },
    { name: "emptyText", label: "Text when there are no Releases", kind: "text", hint: "Optional. Leave empty for \"No releases yet.\"" },
    { name: "moreLink", label: "Link after the Releases", kind: "text", hint: "Optional: an address, such as /music/songs." },
    { name: "moreLabel", label: "That link's words", kind: "text", hint: "Such as All songs." },
  ],
  async load({ type, showTypeFilter }, context) {
    const chosen = !type && showTypeFilter ? typeFilterFrom(context.query) : null;
    const found = await discography(context.db, context.artistId, type ? { type } : {});
    const all = (await showSamples(context, "release", found.length)) ? sampleReleases(MOST_SAMPLES, context.now, type || undefined) : found;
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
    { selector: ".c-release-discography--grid, .c-release-discography--compact, .c-release-discography--text", description: "Discography grid: its layout setting" },
    { selector: ".c-release-discography__text", description: "Discography grid: a Release's kind, year, label and title (beside its artwork in the compact layout)" },
    { selector: ".c-release-discography__more", description: "Discography grid: the link after the Releases" },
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
}
.c-release-discography--compact .c-release-discography__items {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 20rem), 1fr));
}
.c-release-discography--compact .c-release-discography__item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--bc-space-2);
  padding: var(--bc-space-2);
  border: 1px solid color-mix(in srgb, var(--bc-color-text) 20%, transparent);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.c-release-discography--compact .c-release-discography__artwork {
  flex-shrink: 0;
  width: 7.5rem;
  margin: 0;
  border-radius: var(--bc-radius);
}
.c-release-discography__text {
  min-width: 0;
}
.c-release-discography--text .c-release-discography__items {
  grid-template-columns: 1fr;
  gap: var(--bc-space-2);
}
/* The whole card follows the title's link. */
.c-release-discography--compact .c-release-discography__title a::after {
  content: "";
  position: absolute;
  inset: 0;
}
.c-release-discography__more {
  margin-block-start: var(--bc-space-3);
  text-align: end;
}`,
  render: ReleaseDiscography,
});

const latestSchema = z.object({
  heading: z.string().trim().max(200),
  includeUpcoming: z.boolean(),
  showArtwork: z.boolean(),
  /** The Release's title as plain text, or as the Page's main heading (a Release-led home Page) or a section heading. */
  titleLevel: z.enum(["p", "h1", "h2"]).default("p"),
});
type LatestProps = z.infer<typeof latestSchema>;

/** The latest release banner: the newest Release out (or the next one coming, with its pre-save link), with a Listen button. */
export function ReleaseLatest({ heading, showArtwork, titleLevel, data }: LatestProps & { data: ListedRelease | null }) {
  if (!data) return null;
  const Title = titleLevel;
  return (
    <section className="c-release-latest" aria-label={heading || (data.upcoming ? "Coming soon" : "Latest release")}>
      {showArtwork ? <Artwork cover={data.cover} className="c-release-latest__artwork" sizes="(min-width: 40rem) 20rem, 100vw" /> : null}
      <div className="c-release-latest__text">
        {heading ? <p className="c-release-latest__heading">{heading}</p> : null}
        <Title className="c-release-latest__title">{data.href ? <a href={data.href}>{data.title}</a> : data.title}</Title>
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
  defaults: { heading: "Latest release", includeUpcoming: false, showArtwork: true, titleLevel: "p" },
  fields: [
    { name: "heading", label: "Label", kind: "text", hint: "Optional, such as Latest release or Out now." },
    {
      name: "titleLevel",
      label: "The Release's title is",
      kind: "select",
      options: [
        { value: "p", label: "Plain text" },
        { value: "h1", label: "The Page's main heading (when the banner leads the Page)" },
        { value: "h2", label: "A section heading" },
      ],
    },
    { name: "includeUpcoming", label: "Show the next Release coming, when one is announced", kind: "checkbox" },
    { name: "showArtwork", label: "Show artwork", kind: "checkbox" },
  ],
  async load({ includeUpcoming }, context) {
    const day = today(context);
    const found = (includeUpcoming ? await nextRelease(context.db, context.artistId, day) : null) ?? (await latestRelease(context.db, context.artistId, day));
    const release = found ?? ((await showSamples(context, "release", 0)) ? sampleReleases(1, context.now)[0]! : null);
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
  font-weight: var(--bc-heading-weight);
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

const linksSchema = z.object({
  heading: z.string().trim().max(200),
  showServices: z.boolean(),
  showBuyLinks: z.boolean(),
  layout: z.enum(["links", "players"]).default("links"),
  playersLabel: z.string().trim().max(60).default("Listen on"),
});
type LinksProps = z.infer<typeof linksSchema>;
type LinksData = (ListedRelease & { consent: PlayerConsentData }) | null;

/** The Release's links that open a player a Site can frame (Spotify, Apple Music), in the usual order of services. */
function releasePlayers(release: SiteRelease): ReleasePlayer[] {
  return STREAMING_SERVICES.flatMap((service) => {
    const link = release.streamingLinks[service];
    const player = link ? streamingPlayer(service, link) : null;
    return link && player ? [{ ...player, service, name: STREAMING_SERVICE_LABELS[service], link, icon: brandIconPath(link) }] : [];
  });
}

/**
 * Streaming and buy links: a Listen button to the smart link where set (or
 * Pre-save before release day), then each streaming service and where to buy.
 */
export function ReleaseLinks({ heading, showServices, showBuyLinks, layout, playersLabel, data }: LinksProps & { data: LinksData }) {
  if (!data) return null;
  if (layout === "players") {
    const players = releasePlayers(data);
    if (players.length === 0) return null;
    return (
      <section className="c-release-links c-release-links--players" aria-label={heading ? undefined : `Listen to ${data.title}`}>
        {heading ? <h2 className="c-release-links__heading">{heading}</h2> : null}
        <ReleasePlayers
          label={playersLabel}
          title={data.title}
          players={players}
          consentBox={data.consent.allowed ? null : <PlayerConsent block="c-release-links" service="streaming" title={data.title} returnPath={data.consent.returnPath} />}
        />
      </section>
    );
  }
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
              <a href={data.streamingLinks[service]} ping={clickPing("listen-click")} className={`c-release-links__service c-release-links__service--${service}`}>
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

export const releaseLinksComponent = defineComponent<LinksProps, LinksData>({
  type: "release-links",
  name: "Streaming links",
  description: "Listen (the smart link where set), each streaming service and where to buy. On a Release layout, for that Release; elsewhere, the latest one out.",
  schema: linksSchema,
  defaults: { heading: "", showServices: true, showBuyLinks: true, layout: "links", playersLabel: "Listen on" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional, such as Listen." },
    {
      name: "layout",
      label: "Show",
      kind: "select",
      options: [
        { value: "links", label: "Links: Listen, each service, where to buy" },
        { value: "players", label: "Players: a button for Spotify and Apple Music, each opening its player" },
      ],
    },
    { name: "playersLabel", label: "Words above the player buttons", kind: "text", hint: "Such as Listen on." },
    { name: "showServices", label: "List each streaming service", kind: "checkbox", hint: "Always listed when there is no smart link." },
    { name: "showBuyLinks", label: "Show where to buy", kind: "checkbox" },
  ],
  async load(_, context) {
    const release =
      shownRelease(context) ??
      (await latestRelease(context.db, context.artistId, today(context))) ??
      // In a preview, while the Artist has no Release live, Sample content fills it.
      ((await showSamples(context, "release", 0)) ? EXAMPLE_RELEASE(today(context)) : null);
    return release ? { ...(await listed([release], context))[0], consent: playerConsent(context) } : null;
  },
  classNames: [
    { selector: ".c-release-links", description: "Streaming links: the whole block" },
    { selector: ".c-release-links__heading", description: "Streaming links: its heading" },
    { selector: ".c-release-links__main", description: "Streaming links: the Listen (smart link) or Pre-save (pre-save link) button" },
    { selector: ".c-release-links__services", description: "Streaming links: the list of services" },
    { selector: ".c-release-links__service", description: "Streaming links: one service's link" },
    { selector: ".c-release-links__service--spotify, .c-release-links__service--bandcamp", description: "Streaming links: one service (also --apple-music, --youtube-music, --amazon-music, --tidal, --deezer, --soundcloud)" },
    { selector: ".c-release-links__buy", description: "Streaming links: where to buy" },
    { selector: ".c-release-links--players", description: "Streaming links: set to show players" },
    { selector: ".c-release-links__players", description: "Streaming links: the player buttons and the open player" },
    { selector: ".c-release-links__players-label", description: "Streaming links: the words above the player buttons" },
    { selector: ".c-release-links__player-buttons", description: "Streaming links: the list of player buttons" },
    { selector: ".c-release-links__player-button", description: "Streaming links: one service's player button (aria-pressed when its player is open)" },
    { selector: ".c-release-links__player-icon", description: "Streaming links: a service's icon on its button" },
    { selector: ".c-release-links__player", description: "Streaming links: where the open player shows" },
    ...playerConsentClassNames("c-release-links", "Streaming links"),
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
}
.c-release-links__players-label {
  margin-block-end: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-release-links__player-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.c-release-links__player-button {
  display: inline-flex;
  align-items: center;
  gap: var(--bc-space-1);
  min-height: 2.75rem;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 1px solid color-mix(in srgb, var(--bc-color-text) 20%, transparent);
  border-radius: var(--bc-radius);
  background: none;
  color: var(--bc-color-text);
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}
.c-release-links__player-button:hover {
  border-color: var(--bc-color-primary);
}
.c-release-links__player-button[aria-pressed="true"] {
  border-color: var(--bc-color-primary);
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
}
.c-release-links__player-icon {
  width: 1.25rem;
  height: 1.25rem;
  fill: currentColor;
}
.c-release-links__player:not(:empty) {
  margin-block-start: var(--bc-space-2);
}
.c-release-links__player iframe {
  display: block;
  width: 100%;
  border: 0;
  border-radius: var(--bc-radius);
}
${playerConsentCss("c-release-links")}`,
  render: ReleaseLinks,
});

const headerSchema = z.object({ showLabel: z.boolean(), metaFirst: z.boolean().default(false), typeNames: typeLinesSchema(1) });
type HeaderProps = z.infer<typeof headerSchema>;
type HeaderData = { release: SiteRelease; upcoming: boolean; artistName: string } | null;

/**
 * The Release's title as the Page's main heading, with its kind, date and
 * label; or, meta first, one line of kind, year and label above the title.
 */
export function ReleaseHeader({ showLabel, metaFirst, typeNames, data }: HeaderProps & { data: HeaderData }) {
  if (!data) return null;
  const { release, upcoming } = data;
  // The Release as JSON-LD (src/content/release-structured-data.ts), for search engines.
  const album = <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(releaseAlbum(release, data.artistName, { upcoming })) }} />;
  if (metaFirst) {
    return (
      <header className="c-release-header c-release-header--meta-first">
        <p className="c-release-header__meta">
          <ReleaseMetaLine release={release} upcoming={upcoming} typeName={releaseTypeName(release.type, typeNames)} showLabel={showLabel} />
        </p>
        <h1>{release.title}</h1>
        {album}
      </header>
    );
  }
  return (
    <header className="c-release-header">
      <h1>{release.title}</h1>
      <p className="c-release-header__meta">
        {`${releaseTypeName(release.type, typeNames)}, `}
        <ReleaseDate release={release} upcoming={upcoming} />
      </p>
      {showLabel && release.label ? <p className="c-release-header__label">{release.label}</p> : null}
      {album}
    </header>
  );
}

export const releaseHeaderComponent = defineComponent<HeaderProps, HeaderData>({
  type: "release-header",
  name: "Release: title and date",
  description: "The Release's title, kind, release date and label.",
  detailOf: "release",
  schema: headerSchema,
  defaults: { showLabel: true, metaFirst: false, typeNames: "" },
  fields: [
    { name: "showLabel", label: "Show the record label", kind: "checkbox" },
    { name: "metaFirst", label: "Put the kind, year and label in one line above the title", kind: "checkbox" },
    {
      name: "typeNames",
      label: "What each kind is called",
      kind: "textarea",
      hint: `Optional, one kind a line: the kind (${RELEASE_TYPES.join(", ")}) and its name, such as "album | Studio Album".`,
    },
  ],
  load: async (_, context) => {
    const release = shownRelease(context);
    return release ? { release, upcoming: release.releaseDate > today(context), artistName: await artistNameOf(context.db, context.artistId) } : null;
  },
  classNames: [
    { selector: ".c-release-header", description: "Release title and date (Detail layout): the whole header" },
    { selector: ".c-release-header h1", description: "Release title and date: the title" },
    { selector: ".c-release-header__meta", description: "Release title and date: its kind and release date" },
    { selector: ".c-release-header__label", description: "Release title and date: the record label" },
    { selector: ".c-release-header--meta-first", description: "Release title and date: with its kind, year and label in one line above the title" },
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

const artworkSchema = z.object({ width: z.enum(["content", "half", "square"]) });
type ArtworkProps = z.infer<typeof artworkSchema>;
const ARTWORK_SIZES = { content: "(min-width: 70ch) 70ch, 100vw", half: "(min-width: 70ch) 35ch, 100vw", square: "(min-width: 48em) 15rem, 60vw" } as const;

/** The Release's artwork, described by its alt text from the media library. */
export function ReleaseArtwork({ width, data }: ArtworkProps & { data: ResolvedMedia | null }) {
  if (!data) return null;
  return (
    <figure className={`c-release-artwork c-release-artwork--${width}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={data.src}
        style={focusStyle(data)}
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
        { value: "square", label: "Small square (beside the tracklist, in Columns)" },
      ],
    },
  ],
  async load(_, context) {
    const id = shownRelease(context)?.artwork;
    if (!id) return null;
    const artwork = (await loadListMedia(context, [id])).get(id);
    return artwork?.kind === "image" ? resolveMedia(artwork) : null;
  },
  classNames: [
    { selector: ".c-release-artwork", description: "Release artwork (Detail layout): the figure holding it" },
    { selector: ".c-release-artwork--half, .c-release-artwork--content, .c-release-artwork--square", description: "Release artwork: its width setting" },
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
}
.c-release-artwork--square {
  margin: 0;
  padding: 0;
}
.c-release-artwork--square img {
  display: block;
  width: 15rem;
  max-width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
  border-radius: var(--bc-radius);
}`,
  render: ReleaseArtwork,
});

const tracklistSchema = z.object({
  heading: z.string().trim().max(200),
  showLyrics: z.boolean(),
  showNumbers: z.boolean().default(false),
  showLengths: z.boolean().default(true),
  linkSongs: z.enum(["always", "with-lyrics"]).default("always"),
  showPlay: z.boolean().default(true),
});
type TracklistProps = z.infer<typeof tracklistSchema>;

/**
 * A track with the address of its Song's page on this Site (src/content/song-titles.ts), or null when it has none,
 * and what plays it (#184), or null when it has no audio the Site can play.
 */
type LinkedTrack = ReleaseTrack & { songHref: string | null; play: QueueTrack | null };
type TracklistData = LinkedTrack[] | null;

/** The tracklist in running order, each with its length, linking to its Song's page where it has one, and its lyrics to open where given. */
export function ReleaseTracklist({ heading, showLyrics, showNumbers, showLengths, showPlay, data }: TracklistProps & { data: TracklistData }) {
  if (!data || data.length === 0) return null;
  const queue = showPlay ? data.flatMap((track) => (track.play ? [track.play] : [])) : [];
  return (
    <section className={`c-release-tracklist${showNumbers ? " c-release-tracklist--numbered" : ""}`} aria-label={heading ? undefined : "Tracklist"}>
      {heading ? <h2>{heading}</h2> : null}
      <ol className="c-release-tracklist__tracks">
        {data.map((track, i) => (
          <li key={i} className="c-release-tracklist__track">
            {/* The list itself numbers the tracks for screen readers. */}
            {showNumbers ? (
              <span className="c-release-tracklist__number" aria-hidden="true">
                {i + 1}
              </span>
            ) : null}
            {track.play && queue.length ? <TrackPlayButton tracks={queue} index={queue.indexOf(track.play)} /> : null}
            <span className="c-release-tracklist__title">{track.songHref ? <a href={track.songHref}>{track.title}</a> : track.title}</span>
            {showLengths && track.length ? (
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
  defaults: { heading: "Tracklist", showLyrics: true, showNumbers: false, showLengths: true, linkSongs: "always", showPlay: true },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "showLyrics", label: "Show lyrics (visitors open them one track at a time)", kind: "checkbox" },
    { name: "showNumbers", label: "Show each track's number in a column of its own", kind: "checkbox" },
    { name: "showLengths", label: "Show each track's length", kind: "checkbox" },
    { name: "showPlay", label: "Show a play button on tracks with audio", kind: "checkbox", hint: "Tracks play their audio file from the media library, chosen on the Release." },
    {
      name: "linkSongs",
      label: "Link tracks to their Songs",
      kind: "select",
      options: [
        { value: "always", label: "Every track that is a Song" },
        { value: "with-lyrics", label: "Only Songs with lyrics" },
      ],
    },
  ],
  async load({ linkSongs, showPlay }, context) {
    const release = shownRelease(context);
    if (!release) return null;
    // Without a Song layout there is nowhere to link, so the Songs are not looked up.
    const songs = context.detailPatterns.song ? await songsForTitles(context.db, context.artistId, release.tracks.map((t) => t.title)) : new Map();
    const plays = showPlay ? await playableTracks(context.db, context.artistId, release.tracks.map((track) => ({ release: release.title, track }))) : [];
    const tracks = release.tracks.map((track, i) => {
      const song = songs.get(track.title);
      const linked = song && (linkSongs === "always" || song.hasLyrics);
      return { ...track, songHref: linked ? songHref(context, song.slug) : null, play: plays[i] ?? null };
    });
    return tracks;
  },
  classNames: [
    { selector: ".c-release-tracklist", description: "Release tracklist (Detail layout): the whole block" },
    { selector: ".c-release-tracklist h2", description: "Release tracklist: its heading" },
    { selector: ".c-release-tracklist__tracks", description: "Release tracklist: the numbered tracks" },
    { selector: ".c-release-tracklist__track", description: "Release tracklist: one track" },
    { selector: ".c-release-tracklist__title", description: "Release tracklist: a track's title, linking to its Song" },
    { selector: ".c-release-tracklist__length", description: "Release tracklist: a track's length" },
    { selector: ".c-release-tracklist__lyrics", description: "Release tracklist: a track's lyrics, opened by the visitor" },
    { selector: ".c-release-tracklist--numbered", description: "Release tracklist: set to show each track's number" },
    { selector: ".c-release-tracklist__number", description: "Release tracklist: a track's number" },
    { selector: ".c-release-tracklist__audio", description: "Release tracklist: a track's play button, clip note and time played" },
    { selector: ".c-release-tracklist__play", description: "Release tracklist: a track's play/pause button ([data-playing] while it plays)" },
    { selector: ".c-release-tracklist__clip", description: "Release tracklist: the Clip note on tracks whose audio is a clip" },
    { selector: ".c-release-tracklist__progress", description: "Release tracklist: time played of the track loaded" },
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
.c-release-tracklist--numbered .c-release-tracklist__tracks {
  padding: 0;
  list-style: none;
}
.c-release-tracklist--numbered .c-release-tracklist__track {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 var(--bc-space-2);
}
.c-release-tracklist__number {
  flex-shrink: 0;
  width: 1.5rem;
  text-align: end;
  font-variant-numeric: tabular-nums;
  color: var(--bc-color-muted-text);
}
.c-release-tracklist__length {
  margin-inline-start: var(--bc-space-2);
  color: var(--bc-color-muted-text);
}
.c-release-tracklist__audio {
  display: inline-flex;
  align-items: center;
  gap: var(--bc-space-1);
  margin-inline-end: var(--bc-space-2);
  vertical-align: middle;
}
.c-release-tracklist__play {
  display: inline-grid;
  place-items: center;
  width: 2.75rem;
  height: 2.75rem;
  padding: 0;
  border: 1px solid var(--bc-button-border);
  border-radius: 50%;
  background: var(--bc-button-background);
  color: var(--bc-button-text);
  cursor: pointer;
}
.c-release-tracklist__clip,
.c-release-tracklist__progress {
  font-size: 0.875em;
  font-variant-numeric: tabular-nums;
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
export function ReleaseStory({ heading, data, media }: StoryProps & { data: SiteRelease | null; media?: MediaLookup }) {
  if (!data || data.story.length === 0) return null;
  return (
    <section className="c-release-story" aria-label={heading ? undefined : "The story"}>
      {heading ? <h2>{heading}</h2> : null}
      <RichTextBlocks blocks={underHeading(data.story, !!heading)} media={media} />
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
