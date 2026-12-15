import type { CSSProperties } from "react";
import { z } from "zod";
import { isoSiteDate, middayOf } from "../content/dates";
import { examplePhotoGallery, liveGalleries, liveGallery, type SitePhotoGallery } from "../content/photo-galleries-public";
import { fillUrlPattern } from "../content/url-pattern";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { DateAndCount, GALLERY_HEADER_DEFAULTS, GalleryHeader, GalleryPreviews, galleryHeaderFields, galleryHeaderSchema, galleryListClassNames, galleryListCss, galleryListFields, galleryListSettings, listItem, moreThanShown, type GalleryHeaderProps } from "./gallery-parts";
import { GalleryLightbox } from "./gallery-lightbox";
import { galleryOrderField, galleryOrderSchema } from "./list-filter";
import { focusStyle, resolveMedia, type ResolvedMedia } from "./media";
import { Pager, pageWindow, type PagedData } from "./paging";
import { loadListMedia, samplePhotoGalleries, showSamples } from "../content/sample-content";

/**
 * Photo gallery Components: the photo gallery itself (grid, masonry,
 * carousel or rows, with a lightbox), the paged list of galleries, and the header of
 * the Photo gallery Detail layout.
 *
 * Each thumbnail links to its large image; with JavaScript the link opens
 * the lightbox (src/components/gallery-lightbox.tsx), a modal dialog that
 * loads only the photo on show. Thumbnails past the first few load as they
 * scroll into view, so galleries of hundreds of photos stay quick.
 */

function photoCount(n: number) {
  return n === 1 ? "1 photo" : `${n.toLocaleString("en-GB")} photos`;
}

/** The gallery a Photo gallery layout is showing, if any. */
function shownGallery(context: ComponentContext) {
  return context.detail?.type === "photo-gallery" ? context.detail.gallery : null;
}

type ShownPhoto = { image: ResolvedMedia; caption: string; credit: string };
type GalleryData = { id: string; title: string; photos: ShownPhoto[] } | null;

const LAYOUTS = ["grid", "masonry", "carousel", "rows"] as const;
type Layout = (typeof LAYOUTS)[number];

const THUMB_SIZES: Record<Layout, string> = {
  grid: "(min-width: 40rem) 15rem, 50vw",
  masonry: "(min-width: 40rem) 20rem, 100vw",
  carousel: "(min-width: 40rem) 30rem, 85vw",
  rows: "(min-width: 40rem) 25rem, 60vw",
};

/** A photo's width over its height, for rows; square when its size isn't known. */
function photoRatio(image: ResolvedMedia) {
  return image.width && image.height ? Number((image.width / image.height).toFixed(3)) : 1;
}

/** Photos shown before the rest load lazily: about the first screenful. */
const EAGER_PHOTOS = 4;

const gallerySchema = z.object({
  gallery: z.union([z.literal(""), z.uuid()]),
  heading: z.string().trim().max(200),
  layout: z.enum(LAYOUTS),
  lightbox: z.boolean(),
  showCaptions: z.boolean(),
  captionsOver: z.boolean().default(false),
  lightboxThumbnails: z.boolean().default(false),
  emptyText: z.string().trim().max(200).default(""),
});
type GalleryProps = z.infer<typeof gallerySchema>;

function Caption({ photo }: { photo: ShownPhoto }) {
  if (!photo.caption && !photo.credit) return null;
  return (
    <figcaption>
      {photo.caption}
      {photo.credit ? <span className="c-photo-gallery__credit">{`Photo: ${photo.credit}`}</span> : null}
    </figcaption>
  );
}

/** A photo gallery: its photos in order as a grid, masonry or carousel, each opening larger in a lightbox. */
export function PhotoGallery({ heading, layout, lightbox, showCaptions, captionsOver, lightboxThumbnails, emptyText, data }: GalleryProps & { data: GalleryData }) {
  if (!data) return null;
  if (data.photos.length === 0) return emptyText ? <p className="c-photo-gallery__empty">{emptyText}</p> : null;
  const total = data.photos.length;
  // In rows each photo is cut to the row's height, so captions can only go over it.
  const over = showCaptions && (captionsOver || layout === "rows");
  const label = heading || `${data.title}: photos`;
  const list = (
    <ul className="c-photo-gallery__items">
      {data.photos.map((photo, i) => {
        const img = (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photo.image.src}
            style={focusStyle(photo.image)}
            srcSet={photo.image.srcSet}
            sizes={THUMB_SIZES[layout]}
            alt={photo.image.alt ?? ""}
            width={photo.image.width ?? undefined}
            height={photo.image.height ?? undefined}
            loading={i < EAGER_PHOTOS ? undefined : "lazy"}
            decoding="async"
          />
        );
        const figure = (
          <figure>
            {lightbox ? (
              <a href={photo.image.src} data-photo={i} className="c-photo-gallery__open">
                {img}
                <span className="bc-visually-hidden">{layout === "carousel" ? "Open larger" : `Open photo ${i + 1} of ${total} larger`}</span>
              </a>
            ) : (
              img
            )}
            {showCaptions ? <Caption photo={photo} /> : null}
          </figure>
        );
        return (
          // In rows, each photo keeps its own shape: its width follows from the row's height.
          <li key={i} className="c-photo-gallery__item" style={layout === "rows" ? ({ "--c-photo-gallery-ratio": photoRatio(photo.image) } as CSSProperties) : undefined}>
            {layout === "carousel" ? (
              // A carousel's slides are named "N of M", as the WAI-ARIA carousel pattern has them.
              <div role="group" aria-roledescription="slide" aria-label={`${i + 1} of ${total}`}>
                {figure}
              </div>
            ) : (
              figure
            )}
          </li>
        );
      })}
    </ul>
  );
  // A carousel scrolls sideways: its region can take focus, so keyboard users can scroll it too.
  // It only ever moves when the visitor scrolls it, so it needs no pause button.
  const shown = layout === "carousel" ? (
    <div className="c-photo-gallery__scroller" tabIndex={0} role="region" aria-roledescription="carousel" aria-label={`${label}, scroll sideways for more`}>
      {list}
    </div>
  ) : (
    list
  );
  return (
    <section className={`c-photo-gallery c-photo-gallery--${layout}${over ? " c-photo-gallery--captions-over" : ""}`} aria-label={heading ? undefined : label}>
      {heading ? <h2 className="c-photo-gallery__heading">{heading}</h2> : null}
      {lightbox ? (
        <GalleryLightbox
          title={data.title}
          showCaptions={showCaptions}
          showThumbnails={lightboxThumbnails}
          photos={data.photos.map((p) => ({ ...p.image, alt: p.image.alt ?? "", caption: p.caption, credit: p.credit }))}
        >
          {shown}
        </GalleryLightbox>
      ) : (
        shown
      )}
    </section>
  );
}

export const photoGalleryComponent = defineComponent<GalleryProps, GalleryData>({
  type: "photo-gallery",
  name: "Photo gallery",
  description: "A gallery's photos as a grid, masonry, carousel or rows, opening larger in a lightbox. On a Photo gallery layout it can show that gallery.",
  schema: gallerySchema,
  defaults: { gallery: "", heading: "", layout: "grid", lightbox: true, showCaptions: true, captionsOver: false, lightboxThumbnails: false, emptyText: "" },
  fields: [
    { name: "gallery", label: "Gallery", kind: "content", contentType: "photo-gallery", emptyLabel: "The gallery this Photo gallery layout shows" },
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "grid", label: "Grid: square thumbnails" },
        { value: "masonry", label: "Masonry: columns, each photo its own shape (in order down each column)" },
        { value: "carousel", label: "Carousel: one row, scrolled sideways" },
        { value: "rows", label: "Rows: each photo its own shape, the rows filling the width (in order along each row)" },
      ],
    },
    { name: "lightbox", label: "Open photos larger when chosen (lightbox)", kind: "checkbox" },
    { name: "showCaptions", label: "Show captions and credits", kind: "checkbox" },
    { name: "captionsOver", label: "Captions over the photo, shown on pointing or focus", kind: "checkbox", hint: "Always shown on touch screens and without the lightbox. Rows always have them over the photo." },
    { name: "lightboxThumbnails", label: "Small photos to pick from in the lightbox", kind: "checkbox" },
    { name: "emptyText", label: "Text when the gallery has no photos yet", kind: "text", hint: "Optional: with none, nothing shows." },
  ],
  async load({ gallery }, context) {
    const found: SitePhotoGallery | null =
      (gallery ? await liveGallery(context.db, context.artistId, { id: gallery }) : shownGallery(context)) ??
      // In a preview, while the Artist has no gallery live, Sample content fills it.
      ((await showSamples(context, "photo-gallery", 0)) ? examplePhotoGallery(isoSiteDate(context.now)) : null);
    if (!found) return null;
    const media = await loadListMedia(context, found.photos.map((p) => p.media));
    const photos = found.photos.flatMap((photo) => {
      const item = media.get(photo.media);
      // A photo deleted from the media library (or no longer an image) simply drops out.
      return item?.kind === "image" ? [{ image: resolveMedia(item), caption: photo.caption, credit: photo.credit }] : [];
    });
    return { id: found.id, title: found.title, photos };
  },
  classNames: [
    { selector: ".c-photo-gallery", description: "Photo gallery: the whole gallery" },
    { selector: ".c-photo-gallery--grid, .c-photo-gallery--masonry, .c-photo-gallery--carousel, .c-photo-gallery--rows", description: "Photo gallery: its layout setting" },
    { selector: ".c-photo-gallery--captions-over", description: "Photo gallery: captions over the photos" },
    { selector: ".c-photo-gallery__heading", description: "Photo gallery: its heading" },
    { selector: ".c-photo-gallery__empty", description: "Photo gallery: shown when the gallery has no photos yet" },
    { selector: ".c-photo-gallery__items", description: "Photo gallery: the photos; in rows, --c-photo-gallery-row-height sets the rows' height (12rem)" },
    { selector: ".c-photo-gallery__item", description: "Photo gallery: one photo, with its caption; in rows, --c-photo-gallery-ratio is the photo's own shape (width over height)" },
    { selector: ".c-photo-gallery__scroller", description: "Photo gallery: the carousel's sideways-scrolling region" },
    { selector: ".c-photo-gallery__open", description: "Photo gallery: the link opening a photo larger" },
    { selector: ".c-photo-gallery__credit", description: "Photo gallery: who took a photo" },
    { selector: ".c-photo-gallery__lightbox", description: "Photo gallery: one photo opened larger" },
    { selector: ".c-photo-gallery__lightbox-nav", description: "Photo gallery: the Previous, Next and Close buttons of the larger view" },
    { selector: ".c-photo-gallery__close", description: "Photo gallery: the Close button of the larger view" },
    { selector: ".c-photo-gallery__lightbox-title", description: "Photo gallery: the gallery's title in the larger view" },
    { selector: ".c-photo-gallery__lightbox-thumbnails", description: "Photo gallery: the small photos to pick from in the larger view" },
    { selector: ".c-photo-gallery__lightbox-thumbnail", description: "Photo gallery: one small photo in the larger view (aria-current on the one shown)" },
  ],
  css: `.c-photo-gallery {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-photo-gallery__heading {
  margin-block-end: var(--bc-space-3);
}
.c-photo-gallery__items {
  padding: 0;
  list-style: none;
}
.c-photo-gallery__item figure {
  margin: 0;
}
.c-photo-gallery__item img {
  display: block;
  width: 100%;
  height: auto;
}
.c-photo-gallery figcaption {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-photo-gallery__credit {
  display: block;
}
.c-photo-gallery--grid .c-photo-gallery__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(12rem, 1fr));
  gap: var(--bc-space-2);
}
.c-photo-gallery--grid .c-photo-gallery__item img {
  aspect-ratio: 1;
  object-fit: cover;
}
.c-photo-gallery--masonry .c-photo-gallery__items {
  columns: 16rem;
  column-gap: var(--bc-space-2);
}
.c-photo-gallery--masonry .c-photo-gallery__item {
  break-inside: avoid;
  margin-block-end: var(--bc-space-2);
}
.c-photo-gallery__scroller {
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  padding-block-end: var(--bc-space-2);
}
.c-photo-gallery--carousel .c-photo-gallery__items {
  display: flex;
  gap: var(--bc-space-2);
}
.c-photo-gallery--carousel .c-photo-gallery__item {
  flex: 0 0 min(30rem, 85%);
  scroll-snap-align: start;
  /* Holds each photo's visually hidden label inside the scroller, or the Page would scroll sideways too. */
  position: relative;
}
.c-photo-gallery--rows .c-photo-gallery__items {
  --c-photo-gallery-row-height: 12rem;
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
}
/* Each photo grows in proportion to its shape, so a row's photos share one height. */
.c-photo-gallery--rows .c-photo-gallery__item {
  flex: calc(var(--c-photo-gallery-ratio) * 100) 1 calc(var(--c-photo-gallery-ratio) * var(--c-photo-gallery-row-height));
  height: var(--c-photo-gallery-row-height);
  position: relative;
  overflow: hidden;
}
/* The last row keeps its photos' shapes rather than stretching across. */
.c-photo-gallery--rows .c-photo-gallery__items::after {
  content: "";
  flex-grow: 1000000;
}
.c-photo-gallery--rows .c-photo-gallery__item :is(figure, a) {
  display: block;
  height: 100%;
}
.c-photo-gallery--rows .c-photo-gallery__item img {
  height: 100%;
  object-fit: cover;
}
.c-photo-gallery--captions-over .c-photo-gallery__item {
  position: relative;
}
.c-photo-gallery--captions-over .c-photo-gallery__item figcaption {
  position: absolute;
  inset: auto 0 0;
  margin: 0;
  padding: var(--bc-space-2) var(--bc-space-1) var(--bc-space-1);
  background: color-mix(in srgb, var(--bc-color-background) 85%, transparent);
  color: var(--bc-color-text);
  pointer-events: none;
}
/* Hidden until pointed at or focused only where a pointer can point and the photo takes focus (it opens larger). */
@media (hover: hover) {
  .c-photo-gallery--captions-over .c-photo-gallery__item:has(.c-photo-gallery__open) figcaption {
    opacity: 0;
  }
  .c-photo-gallery--captions-over .c-photo-gallery__item:is(:hover, :focus-within) figcaption {
    opacity: 1;
  }
}
.c-photo-gallery__lightbox {
  width: 100vw;
  max-width: none;
  height: 100vh;
  max-height: none;
  margin: 0;
  border: 0;
  padding: var(--bc-space-3);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
}
.c-photo-gallery__lightbox[open] {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--bc-space-2);
}
.c-photo-gallery__lightbox figure {
  margin: 0;
  text-align: center;
}
.c-photo-gallery__lightbox img {
  max-width: 100%;
  max-height: 80vh;
  width: auto;
  height: auto;
  margin-inline: auto;
}
.c-photo-gallery__lightbox-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--bc-space-3);
}
.c-photo-gallery__lightbox-nav button {
  min-height: 2.75rem;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 1px solid var(--bc-color-text);
  border-radius: var(--bc-radius);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
/* Room for the strip of small photos under the photo. */
.c-photo-gallery__lightbox:has(.c-photo-gallery__lightbox-thumbnails) figure img {
  max-height: calc(100vh - 15rem);
}
.c-photo-gallery__lightbox-thumbnails {
  flex: none;
  display: flex;
  gap: var(--bc-space-1);
  max-width: 100%;
  overflow-x: auto;
  padding: var(--bc-space-1);
}
.c-photo-gallery__lightbox-thumbnail {
  flex: none;
  padding: 0;
  border: 2px solid transparent;
  border-radius: var(--bc-radius);
  background: none;
  cursor: pointer;
}
.c-photo-gallery__lightbox-thumbnail img {
  display: block;
  width: 3.5rem;
  height: 3.5rem;
  object-fit: cover;
}
.c-photo-gallery__lightbox-thumbnail[aria-current="true"] {
  border-color: var(--bc-color-primary);
}
.c-photo-gallery__lightbox-nav button:disabled {
  opacity: 0.5;
  cursor: default;
}`,
  render: PhotoGallery,
});

/** The gallery's title as the Page's main heading, with its date, how many photos it has, and its description. */
export function PhotoGalleryHeader({ data, ...props }: GalleryHeaderProps & { data: SitePhotoGallery | null }) {
  return data ? <GalleryHeader block="c-photo-gallery-header" gallery={data} count={photoCount(data.photos.length)} {...props} /> : null;
}

export const photoGalleryHeaderComponent = defineComponent<GalleryHeaderProps, SitePhotoGallery | null>({
  type: "photo-gallery-header",
  name: "Photo gallery: title and date",
  description: "The gallery's title, date, how many photos it has, and its description.",
  detailOf: "photo-gallery",
  schema: galleryHeaderSchema,
  defaults: GALLERY_HEADER_DEFAULTS,
  fields: galleryHeaderFields("photos"),
  load: async (_, context) => shownGallery(context),
  classNames: [
    { selector: ".c-photo-gallery-header", description: "Photo gallery title and date (Detail layout): the whole header" },
    { selector: ".c-photo-gallery-header--meta-first", description: "Photo gallery title and date: with the date and count above the title" },
    { selector: ".c-photo-gallery-header h1", description: "Photo gallery title and date: the title" },
    { selector: ".c-photo-gallery-header__meta", description: "Photo gallery title and date: its date and photo count" },
    { selector: ".c-photo-gallery-header__description", description: "Photo gallery title and date: the gallery's description" },
  ],
  css: `.c-photo-gallery-header {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-photo-gallery-header__meta {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}
.c-photo-gallery-header__description {
  max-width: 70ch;
  margin-block-start: var(--bc-space-1);
  white-space: pre-line;
}`,
  render: PhotoGalleryHeader,
});

const listSchema = z.object({
  heading: z.string().trim().max(200),
  pageSize: z.number().int().min(1).max(50),
  order: galleryOrderSchema,
  ...galleryListSettings,
});
type ListProps = z.infer<typeof listSchema>;
type ListedGallery = { id: string; title: string; date: string; photoCount: number; href: string | null; cover: ResolvedMedia | null; previews: ResolvedMedia[] };
type ListData = PagedData & { galleries: ListedGallery[]; basePath: string };

/** The photo gallery list: the Artist's galleries, newest first or in their hand-set order, a page at a time, each with its cover, previews and photo count. */
export function PhotoGalleryList({ heading, layout, featureFirst, showDates, emptyText, data }: ListProps & { data: ListData }) {
  const { galleries, paging } = data;
  const Heading = heading ? ("h3" as const) : ("h2" as const);
  return (
    <section className={`c-photo-gallery-list c-photo-gallery-list--${layout}`} aria-label={heading ? undefined : "Photo galleries"}>
      {heading ? <h2 className="c-photo-gallery-list__heading">{heading}</h2> : null}
      {galleries.length === 0 ? (
        <p className="c-photo-gallery-list__empty">{emptyText || "No photo galleries yet."}</p>
      ) : (
        <ul className="c-photo-gallery-list__items">
          {galleries.map((gallery, i) => {
            const shown = listItem("c-photo-gallery-list", { featureFirst, pageNumber: paging.pageNumber }, i);
            return (
              <li key={gallery.id} className={shown.className}>
              {gallery.cover ? (
                // Decorative: the linked title beside it says what the gallery is.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="c-photo-gallery-list__cover"
                  src={gallery.cover.src}
                  style={focusStyle(gallery.cover)}
                  srcSet={gallery.cover.srcSet}
                  sizes={shown.coverSizes}
                  alt=""
                  width={gallery.cover.width ?? undefined}
                  height={gallery.cover.height ?? undefined}
                  loading="lazy"
                  decoding="async"
                />
              ) : null}
              <GalleryPreviews block="c-photo-gallery-list" previews={gallery.previews} more={moreThanShown(gallery.photoCount, gallery.previews.length)} />
              <Heading className="c-photo-gallery-list__title">{gallery.href ? <a href={gallery.href}>{gallery.title}</a> : gallery.title}</Heading>
              <p className="c-photo-gallery-list__meta">
                <DateAndCount date={showDates ? gallery.date : null} count={photoCount(gallery.photoCount)} />
              </p>
              </li>
            );
          })}
        </ul>
      )}
      <Pager basePath={data.basePath} pageNumber={paging.pageNumber} pageCount={paging.pageCount} label={heading ? `${heading}: pages` : "Photo gallery pages"} />
    </section>
  );
}

export const photoGalleryListComponent = defineComponent<ListProps, ListData>({
  type: "photo-gallery-list",
  name: "Photo gallery list",
  description: "The Artist's Photo galleries, newest first or in a hand-set order, with covers and photo counts, a page at a time.",
  schema: listSchema,
  defaults: { heading: "Photos", pageSize: 12, order: "newest", layout: "plain", featureFirst: false, showDates: true, hideEmpty: false, previews: 0, emptyText: "" },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Galleries per page", kind: "number", hint: "From 1 to 50." },
    galleryOrderField("Content → Photo galleries"),
    ...galleryListFields("photos"),
  ],
  async load({ pageSize, order, hideEmpty, previews }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const live = await liveGalleries(context.db, context.artistId, { limit, offset, order, withPhotos: hideEmpty });
    const samples = (await showSamples(context, "photo-gallery", live.total)) ? samplePhotoGalleries(pageSize, context.now) : null;
    const found = samples ? { galleries: samples, total: samples.length } : live;
    const images = await loadListMedia(
      context,
      found.galleries.flatMap((g) => [g.coverMedia, ...g.previewMedia.slice(0, previews)]).filter((id): id is string => !!id),
    );
    const image = (id: string | null) => {
      const item = id ? images.get(id) : undefined;
      return item?.kind === "image" ? resolveMedia(item) : null;
    };
    const pattern = context.detailPatterns["photo-gallery"];
    const { pageCount } = pageWindow(found.total, pageSize, context.pageNumber);
    return {
      galleries: found.galleries.map((g) => ({
        id: g.id,
        title: g.title,
        date: g.date,
        photoCount: g.photoCount,
        href: pattern ? fillUrlPattern(pattern, { slug: g.slug, date: middayOf(g.date) }) : null,
        cover: image(g.coverMedia),
        previews: g.previewMedia.slice(0, previews).flatMap((id) => image(id) ?? []),
      })),
      basePath: context.basePath,
      paging: { pageNumber: context.pageNumber, pageCount },
    };
  },
  classNames: [
    { selector: ".c-photo-gallery-list", description: "Photo gallery list: the whole list" },
    { selector: ".c-photo-gallery-list__heading", description: "Photo gallery list: its heading" },
    { selector: ".c-photo-gallery-list__items", description: "Photo gallery list: the grid of galleries" },
    { selector: ".c-photo-gallery-list__item", description: "Photo gallery list: one gallery" },
    { selector: ".c-photo-gallery-list__cover", description: "Photo gallery list: a gallery's cover" },
    { selector: ".c-photo-gallery-list__title", description: "Photo gallery list: its title, linking to the gallery" },
    { selector: ".c-photo-gallery-list__meta", description: "Photo gallery list: its date and photo count" },
    { selector: ".c-photo-gallery-list__empty", description: "Photo gallery list: shown when there are no galleries" },
    ...galleryListClassNames("c-photo-gallery-list", "Photo gallery list"),
  ],
  css: `.c-photo-gallery-list {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
}
.c-photo-gallery-list__heading {
  margin-block-end: var(--bc-space-3);
}
.c-photo-gallery-list__items {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
  gap: var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-photo-gallery-list__cover {
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  margin-block-end: var(--bc-space-1);
}
.c-photo-gallery-list__meta {
  color: var(--bc-color-muted-text);
}
${galleryListCss("c-photo-gallery-list")}`,
  render: PhotoGalleryList,
});

