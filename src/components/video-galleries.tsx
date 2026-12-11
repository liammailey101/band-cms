import { z } from "zod";
import { formatSiteDate, formatSiteDay, middayOf } from "../content/dates";
import { fillUrlPattern } from "../content/url-pattern";
import { CAPTIONS_CONTENT_TYPE } from "../content/video-galleries";
import { liveVideoGalleries, liveVideoGallery, type SiteVideoGallery } from "../content/video-galleries-public";
import { EMBED_SOURCE_NAMES as SOURCE_NAMES, embedUrl, watchUrl } from "../content/video-links";
import type { GalleryVideo } from "../db/schema";
import { loadArtistMedia } from "../media/media";
import { GalleryPreviews, galleryListClassNames, galleryListCss, galleryListFields, galleryListSettings, moreThanShown, type GalleryPreview } from "./gallery-cards";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { mediaUrl, resolveMedia, videoThumbnailUrl, type ResolvedMedia } from "./media";
import { VideoPicksPlayer } from "./video-picks-player";
import { videoPosterClassNames, videoPosterCss } from "./video-posters";
import { galleryOrderField, galleryOrderSchema } from "./list-filter";
import { Pager, pageWindow, type PagedData } from "./paging";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";

/**
 * Video gallery Components: the video gallery itself (players in a list or
 * grid, with titles and descriptions), the paged list of galleries, and the
 * header of the Video gallery Detail layout.
 *
 * YouTube videos play in YouTube's privacy-enhanced player and Vimeo videos
 * with Do Not Track (src/content/video-links.ts); players past the first
 * load as they scroll into view. Uploaded videos play in the browser's own
 * player, with their captions file when they have one (WCAG 1.2.2).
 */

function videoCount(n: number) {
  return n === 1 ? "1 video" : `${n.toLocaleString("en-GB")} videos`;
}

/** The gallery a Video gallery layout is showing, if any. */
function shownGallery(context: ComponentContext) {
  return context.detail?.type === "video-gallery" ? context.detail.gallery : null;
}

/** One video as the gallery shows it: ready to embed, or an uploaded file with its captions. */
type ShownVideo = { title: string; description: string; /** "1979-12-10", or "" for none. */ date: string } & (
  | { kind: "embed"; source: keyof typeof SOURCE_NAMES; embed: string; watch: string; /** The Site's own still of a YouTube video. */ poster: string | null }
  | { kind: "upload"; src: string; captions: string | null }
);
type GalleryData = { id: string; title: string; videos: ShownVideo[]; consent: PlayerConsentData } | null;

const LAYOUTS = ["list", "grid", "posters"] as const;

const gallerySchema = z.object({
  gallery: z.union([z.literal(""), z.uuid()]),
  heading: z.string().trim().max(200),
  layout: z.enum(LAYOUTS),
  showDescriptions: z.boolean(),
  showDates: z.boolean().default(true),
});
type GalleryProps = z.infer<typeof gallerySchema>;

function Player({ video, index, consent }: { video: ShownVideo; index: number; consent: PlayerConsentData }) {
  if (video.kind === "upload") {
    return (
      <video className="c-video-gallery__player" controls preload="metadata" src={video.src} aria-label={video.title}>
        {video.captions ? <track kind="captions" src={video.captions} srcLang="en" label="English" default /> : null}
        <a href={video.src}>{`Download ${video.title}`}</a>
      </video>
    );
  }
  if (!consent.allowed) {
    return <PlayerConsent block="c-video-gallery" service={SOURCE_NAMES[video.source]} title={video.title} returnPath={consent.returnPath} />;
  }
  return (
    <iframe
      className="c-video-gallery__player"
      src={video.embed}
      title={`${video.title} (${SOURCE_NAMES[video.source]} video)`}
      // The first player loads at once; the rest as they scroll into view.
      loading={index === 0 ? undefined : "lazy"}
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture; web-share"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
    />
  );
}

/** A video gallery: its videos in order, each playable on the page, with its title, date and description. */
export function VideoGallery({ heading, layout, showDescriptions, showDates, data }: GalleryProps & { data: GalleryData }) {
  if (!data || data.videos.length === 0) return null;
  const Title = heading ? ("h3" as const) : ("h2" as const);
  const posters = layout === "posters";
  // In posters, YouTube and Vimeo videos play in a pop-up; `data-video` is the place of each in this list.
  const embeds = data.videos.flatMap((video) => (video.kind === "embed" ? [video] : []));
  const items = (
    <ul className="c-video-gallery__items">
      {data.videos.map((video, i) => (
        <li key={i} className="c-video-gallery__item">
          {posters && video.kind === "embed" ? (
            <a className="c-video-gallery__poster" href={video.watch} data-video={embeds.indexOf(video)}>
              {video.poster ? (
                // Decorative: the link's text names the video.
                // eslint-disable-next-line @next/next/no-img-element
                <img className="c-video-gallery__image" src={video.poster} alt="" width={480} height={270} loading="lazy" decoding="async" />
              ) : null}
              <span className="c-video-gallery__play" aria-hidden="true" />
              <span className="bc-visually-hidden">{`Play ${video.title} (${SOURCE_NAMES[video.source]} video)`}</span>
            </a>
          ) : video.kind === "embed" && !data.consent.allowed ? (
            <Player video={video} index={i} consent={data.consent} />
          ) : (
            <div className="c-video-gallery__frame">
              <Player video={video} index={i} consent={data.consent} />
            </div>
          )}
          <Title className="c-video-gallery__title">{video.title}</Title>
          {showDates && video.date ? (
            <p className="c-video-gallery__date">
              <time dateTime={video.date}>{formatSiteDate(middayOf(video.date))}</time>
            </p>
          ) : null}
          {showDescriptions && video.description ? <p className="c-video-gallery__description">{video.description}</p> : null}
          {video.kind === "embed" && !posters ? (
            <p className="c-video-gallery__watch">
              <a href={video.watch}>
                {`Watch on ${SOURCE_NAMES[video.source]}`}
                <span className="bc-visually-hidden">{`: ${video.title}`}</span>
              </a>
            </p>
          ) : null}
        </li>
      ))}
    </ul>
  );
  return (
    <section className={`c-video-gallery c-video-gallery--${layout}`} aria-label={heading ? undefined : `${data.title}: videos`}>
      {heading ? <h2 className="c-video-gallery__heading">{heading}</h2> : null}
      {posters ? (
        <VideoPicksPlayer
          block="c-video-gallery"
          videos={embeds.map((video) => ({ title: video.title, service: SOURCE_NAMES[video.source], embed: video.embed }))}
          consentBoxes={
            data.consent.allowed
              ? null
              : embeds.map((video, i) => <PlayerConsent key={i} block="c-video-gallery" service={SOURCE_NAMES[video.source]} title={video.title} returnPath={data.consent.returnPath} />)
          }
        >
          {items}
        </VideoPicksPlayer>
      ) : (
        items
      )}
    </section>
  );
}

export const videoGalleryComponent = defineComponent<GalleryProps, GalleryData>({
  type: "video-gallery",
  name: "Video gallery",
  description: "A gallery's videos from YouTube, Vimeo or the media library, playable on the page, with titles, dates and descriptions. On a Video gallery layout it can show that gallery.",
  schema: gallerySchema,
  defaults: { gallery: "", heading: "", layout: "list", showDescriptions: true, showDates: true },
  fields: [
    { name: "gallery", label: "Gallery", kind: "content", contentType: "video-gallery", emptyLabel: "The gallery this Video gallery layout shows" },
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "list", label: "List: one large video after another" },
        { value: "grid", label: "Grid: smaller videos side by side" },
        { value: "posters", label: "Posters: a grid of stills, each playing its video in a pop-up" },
      ],
    },
    { name: "showDescriptions", label: "Show descriptions", kind: "checkbox" },
    { name: "showDates", label: "Show dates", kind: "checkbox", hint: "Of videos given one." },
  ],
  async load({ gallery, layout }, context) {
    const found: SiteVideoGallery | null = gallery ? await liveVideoGallery(context.db, context.artistId, { id: gallery }) : shownGallery(context);
    if (!found) return null;
    const uploads = found.videos.filter((v) => v.source === "upload");
    const media = await loadArtistMedia(context.db, context.artistId, uploads.flatMap((v) => (v.captions ? [v.ref, v.captions] : [v.ref])));
    const videos = found.videos.flatMap((video, i): ShownVideo[] => {
      const title = video.title || `${found.title}: video ${i + 1}`;
      const shown = { title, description: video.description, date: video.date ?? "" };
      if (video.source !== "upload") {
        const embedded = { source: video.source, ref: video.ref };
        // A poster's pop-up plays its video at once: the visitor has just asked for it.
        const embed = embedUrl(embedded, { autoplay: layout === "posters" });
        const poster = video.source === "youtube" ? videoThumbnailUrl(video.ref) : null;
        return [{ ...shown, kind: "embed", source: video.source, embed, watch: watchUrl(embedded), poster }];
      }
      const file = media.get(video.ref);
      // A video deleted from the media library (or no longer a video) simply drops out; so do captions.
      if (file?.kind !== "video") return [];
      const captions = video.captions && media.get(video.captions)?.contentType === CAPTIONS_CONTENT_TYPE ? mediaUrl(video.captions, "original") : null;
      return [{ ...shown, kind: "upload", src: mediaUrl(file.id, "original"), captions }];
    });
    return { id: found.id, title: found.title, videos, consent: playerConsent(context) };
  },
  classNames: [
    { selector: ".c-video-gallery", description: "Video gallery: the whole gallery" },
    { selector: ".c-video-gallery--list, .c-video-gallery--grid, .c-video-gallery--posters", description: "Video gallery: its layout setting" },
    { selector: ".c-video-gallery__heading", description: "Video gallery: its heading" },
    { selector: ".c-video-gallery__items", description: "Video gallery: the videos" },
    { selector: ".c-video-gallery__item", description: "Video gallery: one video, with its title and description" },
    { selector: ".c-video-gallery__title", description: "Video gallery: a video's title" },
    { selector: ".c-video-gallery__date", description: "Video gallery: a video's date" },
    { selector: ".c-video-gallery__description", description: "Video gallery: a video's description" },
    { selector: ".c-video-gallery__watch", description: "Video gallery: the link to watch on YouTube or Vimeo" },
    ...videoPosterClassNames("c-video-gallery", "Video gallery"),
    ...playerConsentClassNames("c-video-gallery", "Video gallery"),
  ],
  css: `.c-video-gallery {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-video-gallery__heading {
  margin-block-end: var(--bc-space-3);
}
.c-video-gallery__items {
  display: grid;
  gap: var(--bc-space-4);
  padding: 0;
  list-style: none;
}
.c-video-gallery--list .c-video-gallery__items {
  max-width: 960px;
}
.c-video-gallery--grid .c-video-gallery__items {
  grid-template-columns: repeat(auto-fill, minmax(18rem, 1fr));
  gap: var(--bc-space-3);
}
.c-video-gallery--posters .c-video-gallery__items {
  grid-template-columns: repeat(auto-fill, minmax(16rem, 1fr));
  gap: var(--bc-space-3);
}
${videoPosterCss("c-video-gallery")}
.c-video-gallery__title {
  margin-block-start: var(--bc-space-2);
}
.c-video-gallery__date {
  color: var(--bc-color-muted-text);
  font-size: 0.875em;
}
.c-video-gallery__description {
  margin-block-start: var(--bc-space-1);
  white-space: pre-line;
}
.c-video-gallery__watch {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
${playerConsentCss("c-video-gallery")}`,
  render: VideoGallery,
});

const headerSchema = z.object({
  showCount: z.boolean(),
  showDescription: z.boolean().default(true),
  showDate: z.boolean().default(true),
  metaFirst: z.boolean().default(false),
});
type HeaderProps = z.infer<typeof headerSchema>;

/** The gallery's title as the Page's main heading, with its date, how many videos it has, and its description. */
export function VideoGalleryHeader({ showCount, showDescription, showDate, metaFirst, data }: HeaderProps & { data: SiteVideoGallery | null }) {
  if (!data) return null;
  const date = showDate ? <time dateTime={data.date}>{formatSiteDay(data.date)}</time> : null;
  const howMany = showCount ? videoCount(data.videos.length) : "";
  const meta =
    date || howMany ? (
      <p className="c-video-gallery-header__meta">
        {date}
        {date && howMany ? ", " : ""}
        {howMany}
      </p>
    ) : null;
  return (
    <header className={metaFirst ? "c-video-gallery-header c-video-gallery-header--meta-first" : "c-video-gallery-header"}>
      {metaFirst ? meta : null}
      <h1>{data.title}</h1>
      {metaFirst ? null : meta}
      {showDescription && data.description ? <p className="c-video-gallery-header__description">{data.description}</p> : null}
    </header>
  );
}

export const videoGalleryHeaderComponent = defineComponent<HeaderProps, SiteVideoGallery | null>({
  type: "video-gallery-header",
  name: "Video gallery: title and date",
  description: "The gallery's title, date, how many videos it has, and its description.",
  detailOf: "video-gallery",
  schema: headerSchema,
  defaults: { showCount: true, showDescription: true, showDate: true, metaFirst: false },
  fields: [
    { name: "showCount", label: "Show how many videos", kind: "checkbox" },
    { name: "showDate", label: "Show the gallery's date", kind: "checkbox" },
    { name: "metaFirst", label: "Date and count above the title", kind: "checkbox" },
    { name: "showDescription", label: "Show the gallery's description", kind: "checkbox" },
  ],
  load: async (_, context) => shownGallery(context),
  classNames: [
    { selector: ".c-video-gallery-header", description: "Video gallery title and date (Detail layout): the whole header" },
    { selector: ".c-video-gallery-header--meta-first", description: "Video gallery title and date: with the date and count above the title" },
    { selector: ".c-video-gallery-header h1", description: "Video gallery title and date: the title" },
    { selector: ".c-video-gallery-header__meta", description: "Video gallery title and date: its date and video count" },
    { selector: ".c-video-gallery-header__description", description: "Video gallery title and date: the gallery's description" },
  ],
  css: `.c-video-gallery-header {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-video-gallery-header__meta {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-video-gallery-header__description {
  margin-block-start: var(--bc-space-2);
  max-width: 70ch;
  white-space: pre-line;
}`,
  render: VideoGalleryHeader,
});

const listSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(1).max(50),
  showDescriptions: z.boolean(),
  order: galleryOrderSchema,
  ...galleryListSettings,
});
type ListProps = z.infer<typeof listSchema>;
type ListedGallery = {
  id: string;
  title: string;
  date: string;
  description: string;
  videoCount: number;
  href: string | null;
  cover: ResolvedMedia | null;
  /** With no cover chosen, the Site's still of its first YouTube video. */
  still: string | null;
  previews: GalleryPreview[];
};
type ListData = PagedData & { galleries: ListedGallery[]; basePath: string };

/** YouTube videos' stills: the only ones the Site can show without loading anything from YouTube or Vimeo. */
function stillOf(video: GalleryVideo) {
  return video.source === "youtube" ? videoThumbnailUrl(video.ref) : null;
}

/** The video gallery list: the Artist's Video galleries, newest first or in their hand-set order, a page at a time, each with its cover, previews, date and description. */
export function VideoGalleryList({ heading, showDescriptions, layout, showDates, previews, emptyText, data }: ListProps & { data: ListData }) {
  const { galleries, paging } = data;
  const Heading = heading ? ("h3" as const) : ("h2" as const);
  return (
    <section className={`c-video-gallery-list c-video-gallery-list--${layout}`} aria-label={heading ? undefined : "Video galleries"}>
      {heading ? <h2 className="c-video-gallery-list__heading">{heading}</h2> : null}
      {galleries.length === 0 ? (
        <p className="c-video-gallery-list__empty">{emptyText || "No video galleries yet."}</p>
      ) : (
        <ul className="c-video-gallery-list__items">
          {galleries.map((gallery) => (
            <li key={gallery.id} className="c-video-gallery-list__item">
              {/* Decorative: the linked title beside it says what the gallery is. */}
              {gallery.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="c-video-gallery-list__cover"
                  src={gallery.cover.src}
                  srcSet={gallery.cover.srcSet}
                  sizes="(min-width: 40rem) 20rem, 100vw"
                  alt=""
                  width={gallery.cover.width ?? undefined}
                  height={gallery.cover.height ?? undefined}
                  loading="lazy"
                  decoding="async"
                />
              ) : gallery.still ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="c-video-gallery-list__cover" src={gallery.still} alt="" width={480} height={270} loading="lazy" decoding="async" />
              ) : null}
              <GalleryPreviews block="c-video-gallery-list" previews={gallery.previews} more={moreThanShown(gallery.videoCount, previews)} />
              <Heading className="c-video-gallery-list__title">{gallery.href ? <a href={gallery.href}>{gallery.title}</a> : gallery.title}</Heading>
              <p className="c-video-gallery-list__meta">
                {showDates ? (
                  <>
                    <time dateTime={gallery.date}>{formatSiteDay(gallery.date)}</time>
                    {", "}
                  </>
                ) : null}
                {videoCount(gallery.videoCount)}
              </p>
              {showDescriptions && gallery.description ? <p className="c-video-gallery-list__description">{gallery.description}</p> : null}
            </li>
          ))}
        </ul>
      )}
      <Pager basePath={data.basePath} pageNumber={paging.pageNumber} pageCount={paging.pageCount} label={heading ? `${heading}: pages` : "Video gallery pages"} />
    </section>
  );
}

export const videoGalleryListComponent = defineComponent<ListProps, ListData>({
  type: "video-gallery-list",
  name: "Video gallery list",
  description: "The Artist's Video galleries, newest first or in a hand-set order, with covers, dates and descriptions, a page at a time.",
  schema: listSchema,
  defaults: { heading: "Videos", pageSize: 12, showDescriptions: true, order: "newest", layout: "plain", showDates: true, hideEmpty: false, previews: 0, emptyText: "" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Galleries per page", kind: "number", hint: "From 1 to 50." },
    { name: "showDescriptions", label: "Show descriptions", kind: "checkbox" },
    galleryOrderField("Content → Video galleries"),
    ...galleryListFields("videos"),
  ],
  async load({ pageSize, order, hideEmpty, previews }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const found = await liveVideoGalleries(context.db, context.artistId, { limit, offset, order, withVideos: hideEmpty });
    const covers = await loadArtistMedia(
      context.db,
      context.artistId,
      found.galleries.map((g) => g.cover).filter((id): id is string => !!id),
    );
    const pattern = context.detailPatterns["video-gallery"];
    const { pageCount } = pageWindow(found.total, pageSize, context.pageNumber);
    return {
      galleries: found.galleries.map((g) => {
        const cover = g.cover ? covers.get(g.cover) : undefined;
        const [first, ...rest] = g.firstVideos;
        return {
          id: g.id,
          title: g.title,
          date: g.date,
          description: g.description,
          videoCount: g.videoCount,
          href: pattern ? fillUrlPattern(pattern, { slug: g.slug, date: middayOf(g.date) }) : null,
          cover: cover?.kind === "image" ? resolveMedia(cover) : null,
          still: first ? stillOf(first) : null,
          previews: rest.slice(0, previews).flatMap((video) => {
            const src = stillOf(video);
            return src ? [{ src }] : [];
          }),
        };
      }),
      basePath: context.basePath,
      paging: { pageNumber: context.pageNumber, pageCount },
    };
  },
  classNames: [
    { selector: ".c-video-gallery-list", description: "Video gallery list: the whole list" },
    { selector: ".c-video-gallery-list__heading", description: "Video gallery list: its heading" },
    { selector: ".c-video-gallery-list__items", description: "Video gallery list: the grid of galleries" },
    { selector: ".c-video-gallery-list__item", description: "Video gallery list: one gallery" },
    { selector: ".c-video-gallery-list__cover", description: "Video gallery list: a gallery's cover" },
    { selector: ".c-video-gallery-list__title", description: "Video gallery list: its title, linking to the gallery" },
    { selector: ".c-video-gallery-list__meta", description: "Video gallery list: its date and video count" },
    { selector: ".c-video-gallery-list__description", description: "Video gallery list: its description" },
    { selector: ".c-video-gallery-list__empty", description: "Video gallery list: shown when there are no galleries" },
    ...galleryListClassNames("c-video-gallery-list", "Video gallery list"),
  ],
  css: `.c-video-gallery-list {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-video-gallery-list__heading {
  margin-block-end: var(--bc-space-3);
}
.c-video-gallery-list__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-video-gallery-list__cover {
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  margin-block-end: var(--bc-space-1);
}
.c-video-gallery-list__meta {
  color: var(--bc-color-muted-text);
}
.c-video-gallery-list__description {
  margin-block-start: var(--bc-space-1);
}
${galleryListCss("c-video-gallery-list")}`,
  render: VideoGalleryList,
});
