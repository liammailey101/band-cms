import { z } from "zod";
import { formatSiteDate, isoSiteDate, middayOf } from "../content/dates";
import { fillUrlPattern } from "../content/url-pattern";
import { CAPTIONS_CONTENT_TYPE } from "../content/video-galleries";
import { exampleVideoGallery, liveVideoGalleries, liveVideoGallery, type SiteVideoGallery } from "../content/video-galleries-public";
import { EMBED_SOURCE_NAMES as SOURCE_NAMES, embedUrl, watchUrl } from "../content/video-links";
import type { GalleryVideo } from "../db/schema";
import { loadArtistMedia } from "../media/media";
import { DateAndCount, GALLERY_HEADER_DEFAULTS, GalleryHeader, GalleryPreviews, galleryHeaderFields, galleryHeaderSchema, galleryListClassNames, galleryListCss, galleryListFields, galleryListSettings, isFeature, listCoverSizes, moreThanShown, type GalleryHeaderProps, type GalleryPreview } from "./gallery-parts";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { focusStyle, mediaUrl, resolveMedia, videoThumbnailUrl, type ResolvedMedia } from "./media";
import { VideoPopUpPlayer } from "./video-popup-player";
import { videoPosterClassNames, videoPosterCss } from "./video-posters";
import { galleryOrderField, galleryOrderSchema } from "./list-filter";
import { Pager, pageWindow, type PagedData } from "./paging";
import { PlayerConsent, playerConsent, playerConsentClassNames, playerConsentCss, type PlayerConsentData } from "./player-consent";
import { loadListMedia, sampleVideoGalleries, showSamples } from "../content/sample-content";
import { isSampleVideo } from "../content/example-item";

/**
 * Video gallery Components: the video gallery itself (players in a list or
 * grid, or posters playing in a pop-up, with titles and descriptions), the paged list of galleries, and the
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
  | { kind: "embed"; source: keyof typeof SOURCE_NAMES; embed: string; watch: string; /** The Site's own still of a YouTube video. */ poster: string | null; /** Sample content in a preview: a grey still, never played. */ sample?: boolean }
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
  emptyText: z.string().trim().max(200).default(""),
});
type GalleryProps = z.infer<typeof gallerySchema>;

function Player({ video, index, consent }: { video: ShownVideo; index: number; consent: PlayerConsentData }) {
  if (video.kind === "embed" && video.sample) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="c-video-gallery__player" src={video.poster ?? ""} alt={`${video.title} (sample video)`} width={480} height={270} loading="lazy" decoding="async" />;
  }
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
export function VideoGallery({ heading, layout, showDescriptions, showDates, emptyText, data }: GalleryProps & { data: GalleryData }) {
  if (!data) return null;
  if (data.videos.length === 0) return emptyText ? <p className="c-video-gallery__empty">{emptyText}</p> : null;
  const Title = heading ? ("h3" as const) : ("h2" as const);
  const posters = layout === "posters";
  // In posters, YouTube and Vimeo videos play in a pop-up; `data-video` is the place of each in this list.
  const embeds = data.videos.flatMap((video) => (video.kind === "embed" && !video.sample ? [video] : []));
  const items = (
    <ul className="c-video-gallery__items">
      {data.videos.map((video, i) => (
        <li key={i} className="c-video-gallery__item">
          {posters && video.kind === "embed" && video.sample ? (
            <span className="c-video-gallery__poster">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="c-video-gallery__image" src={video.poster ?? ""} alt={`${video.title} (sample video)`} width={480} height={270} loading="lazy" decoding="async" />
              <span className="c-video-gallery__play" aria-hidden="true" />
            </span>
          ) : posters && video.kind === "embed" ? (
            <a className="c-video-gallery__poster" href={video.watch} data-video={embeds.indexOf(video)}>
              {video.poster ? (
                // Decorative: the link's text names the video.
                // eslint-disable-next-line @next/next/no-img-element
                <img className="c-video-gallery__image" src={video.poster} alt="" width={480} height={270} loading="lazy" decoding="async" />
              ) : null}
              <span className="c-video-gallery__play" aria-hidden="true" />
              <span className="bc-visually-hidden">{`Play ${video.title} (${SOURCE_NAMES[video.source]} video)`}</span>
            </a>
          ) : video.kind === "embed" && !video.sample && !data.consent.allowed ? (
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
          {video.kind === "embed" && !video.sample && !posters ? (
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
        <VideoPopUpPlayer
          block="c-video-gallery"
          videos={embeds.map((video) => ({ title: video.title, service: SOURCE_NAMES[video.source], embed: video.embed }))}
          consentBoxes={
            data.consent.allowed
              ? null
              : embeds.map((video, i) => <PlayerConsent key={i} block="c-video-gallery" service={SOURCE_NAMES[video.source]} title={video.title} returnPath={data.consent.returnPath} />)
          }
        >
          {items}
        </VideoPopUpPlayer>
      ) : (
        items
      )}
    </section>
  );
}

export const videoGalleryComponent = defineComponent<GalleryProps, GalleryData>({
  type: "video-gallery",
  name: "Video gallery",
  description: "A gallery's videos from YouTube, Vimeo or the media library, playable on the page or from posters in a pop-up, with titles, dates and descriptions. On a Video gallery layout it can show that gallery.",
  schema: gallerySchema,
  defaults: { gallery: "", heading: "", layout: "list", showDescriptions: true, showDates: true, emptyText: "" },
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
    { name: "emptyText", label: "Text when the gallery has no videos yet", kind: "text", hint: "Optional: with none, nothing shows." },
  ],
  async load({ gallery, layout }, context) {
    const found: SiteVideoGallery | null =
      (gallery ? await liveVideoGallery(context.db, context.artistId, { id: gallery }) : shownGallery(context)) ??
      // In a preview, while the Artist has no Video gallery live, Sample content fills it.
      ((await showSamples(context, "video-gallery", 0)) ? exampleVideoGallery(isoSiteDate(context.now)) : null);
    if (!found) return null;
    const uploads = found.videos.filter((v) => v.source === "upload");
    const media = await loadArtistMedia(context.db, context.artistId, uploads.flatMap((v) => (v.captions ? [v.ref, v.captions] : [v.ref])));
    const videos = found.videos.flatMap((video, i): ShownVideo[] => {
      const title = video.title || `${found.title}: video ${i + 1}`;
      const shown = { title, description: video.description, date: video.date ?? "" };
      if (isSampleVideo(video)) return [{ ...shown, kind: "embed", source: "youtube", embed: "", watch: "", poster: videoThumbnailUrl(video.ref), sample: true }];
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
      const captionFile = video.captions ? media.get(video.captions) : undefined;
      const captions = captionFile?.contentType === CAPTIONS_CONTENT_TYPE ? mediaUrl(captionFile.id, "original", captionFile.fileVersion) : null;
      return [{ ...shown, kind: "upload", src: mediaUrl(file.id, "original", file.fileVersion), captions }];
    });
    return { id: found.id, title: found.title, videos, consent: playerConsent(context) };
  },
  classNames: [
    { selector: ".c-video-gallery", description: "Video gallery: the whole gallery" },
    { selector: ".c-video-gallery--list, .c-video-gallery--grid, .c-video-gallery--posters", description: "Video gallery: its layout setting" },
    { selector: ".c-video-gallery__heading", description: "Video gallery: its heading" },
    { selector: ".c-video-gallery__empty", description: "Video gallery: shown when the gallery has no videos yet" },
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

/** The gallery's title as the Page's main heading, with its date, how many videos it has, and its description. */
export function VideoGalleryHeader({ data, ...props }: GalleryHeaderProps & { data: SiteVideoGallery | null }) {
  return data ? <GalleryHeader block="c-video-gallery-header" gallery={data} count={videoCount(data.videos.length)} {...props} /> : null;
}

export const videoGalleryHeaderComponent = defineComponent<GalleryHeaderProps, SiteVideoGallery | null>({
  type: "video-gallery-header",
  name: "Video gallery: title and date",
  description: "The gallery's title, date, how many videos it has, and its description.",
  detailOf: "video-gallery",
  schema: galleryHeaderSchema,
  defaults: GALLERY_HEADER_DEFAULTS,
  fields: galleryHeaderFields("videos"),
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
export function VideoGalleryList({ heading, showDescriptions, layout, featureFirst, showDates, emptyText, data }: ListProps & { data: ListData }) {
  const { galleries, paging } = data;
  const Heading = heading ? ("h3" as const) : ("h2" as const);
  return (
    <section className={`c-video-gallery-list c-video-gallery-list--${layout}`} aria-label={heading ? undefined : "Video galleries"}>
      {heading ? <h2 className="c-video-gallery-list__heading">{heading}</h2> : null}
      {galleries.length === 0 ? (
        <p className="c-video-gallery-list__empty">{emptyText || "No video galleries yet."}</p>
      ) : (
        <ul className="c-video-gallery-list__items">
          {galleries.map((gallery, i) => (
            <li key={gallery.id} className={isFeature(featureFirst, paging.pageNumber, i) ? "c-video-gallery-list__item c-video-gallery-list__item--feature" : "c-video-gallery-list__item"}>
              {/* Decorative: the linked title beside it says what the gallery is. */}
              {gallery.cover ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="c-video-gallery-list__cover"
                  src={gallery.cover.src}
                  style={focusStyle(gallery.cover)}
                  srcSet={gallery.cover.srcSet}
                  sizes={listCoverSizes(isFeature(featureFirst, paging.pageNumber, i))}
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
              <GalleryPreviews block="c-video-gallery-list" previews={gallery.previews} more={moreThanShown(gallery.videoCount, gallery.previews.length)} />
              <Heading className="c-video-gallery-list__title">{gallery.href ? <a href={gallery.href}>{gallery.title}</a> : gallery.title}</Heading>
              <p className="c-video-gallery-list__meta">
                <DateAndCount date={showDates ? gallery.date : null} count={videoCount(gallery.videoCount)} />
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
  defaults: { heading: "Videos", pageSize: 12, showDescriptions: true, order: "newest", layout: "plain", featureFirst: false, showDates: true, hideEmpty: false, previews: 0, emptyText: "" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Galleries per page", kind: "number", hint: "From 1 to 50." },
    { name: "showDescriptions", label: "Show descriptions", kind: "checkbox" },
    galleryOrderField("Content → Video galleries"),
    ...galleryListFields("videos"),
  ],
  async load({ pageSize, order, hideEmpty, previews }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const live = await liveVideoGalleries(context.db, context.artistId, { limit, offset, order, withVideos: hideEmpty });
    const samples = (await showSamples(context, "video-gallery", live.total)) ? sampleVideoGalleries(pageSize, context.now) : null;
    const found = samples ? { galleries: samples, total: samples.length } : live;
    const covers = await loadListMedia(
      context,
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
