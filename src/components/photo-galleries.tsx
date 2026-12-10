import { z } from "zod";
import { formatSiteDay, middayOf } from "../content/dates";
import { liveGalleries, liveGalleryById, type SitePhotoGallery } from "../content/photo-galleries-public";
import { fillUrlPattern } from "../content/url-pattern";
import { isUuid } from "../admin/uuid";
import { loadArtistMedia } from "../media/media";
import type { ComponentContext } from "./definition";
import { defineComponent } from "./definition";
import { resolveMedia, type ResolvedMedia } from "./media";
import { Pager, pageWindow, type PagedData } from "./paging";

/**
 * Photo gallery Components: the photo gallery itself (grid, masonry or
 * carousel, with a lightbox), the paged list of galleries, and the header of
 * the Photo gallery Detail layout.
 *
 * The lightbox needs no JavaScript: each photo links to its own large view
 * (`#<gallery>-photo-<n>`), shown by the `:target` rule, with Previous, Next
 * and Close links. Large views load only when opened, and thumbnails past the
 * first few only as they scroll into view, so galleries of hundreds of photos
 * stay quick.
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

const LAYOUTS = ["grid", "masonry", "carousel"] as const;
type Layout = (typeof LAYOUTS)[number];

const THUMB_SIZES: Record<Layout, string> = {
  grid: "(min-width: 40rem) 15rem, 50vw",
  masonry: "(min-width: 40rem) 20rem, 100vw",
  carousel: "(min-width: 40rem) 30rem, 85vw",
};

/** Photos shown before the rest load lazily: about the first screenful. */
const EAGER_PHOTOS = 4;

const gallerySchema = z.object({
  gallery: z.union([z.literal(""), z.uuid()]),
  heading: z.string().trim().max(200),
  layout: z.enum(LAYOUTS),
  lightbox: z.boolean(),
  showCaptions: z.boolean(),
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
export function PhotoGallery({ heading, layout, lightbox, showCaptions, data }: GalleryProps & { data: GalleryData }) {
  if (!data || data.photos.length === 0) return null;
  const anchor = (i: number) => `g-${data.id}-photo-${i + 1}`;
  const view = (i: number) => `g-${data.id}-view-${i + 1}`;
  const total = data.photos.length;
  const label = heading || `${data.title}: photos`;
  return (
    <section className={`c-photo-gallery c-photo-gallery--${layout}`} aria-label={heading ? undefined : label}>
      {heading ? <h2 className="c-photo-gallery__heading">{heading}</h2> : null}
      <ul
        className="c-photo-gallery__items"
        {...(layout === "carousel" ? { tabIndex: 0, role: "region", "aria-label": `${label}, scroll sideways for more` } : {})}
      >
        {data.photos.map((photo, i) => {
          const img = (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={photo.image.src}
              srcSet={photo.image.srcSet}
              sizes={THUMB_SIZES[layout]}
              alt={photo.image.alt ?? ""}
              width={photo.image.width ?? undefined}
              height={photo.image.height ?? undefined}
              loading={i < EAGER_PHOTOS ? undefined : "lazy"}
              decoding="async"
            />
          );
          return (
            <li key={i} className="c-photo-gallery__item" id={lightbox ? anchor(i) : undefined}>
              <figure>
                {lightbox ? (
                  <a href={`#${view(i)}`} className="c-photo-gallery__open">
                    {img}
                    <span className="bc-visually-hidden">{`Open photo ${i + 1} of ${total} larger`}</span>
                  </a>
                ) : (
                  img
                )}
                {showCaptions ? <Caption photo={photo} /> : null}
              </figure>
            </li>
          );
        })}
      </ul>
      {lightbox
        ? data.photos.map((photo, i) => (
            <section key={i} id={view(i)} className="c-photo-gallery__lightbox" aria-label={`Photo ${i + 1} of ${total}`}>
              <figure>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photo.image.src}
                  srcSet={photo.image.srcSet}
                  sizes="100vw"
                  alt={photo.image.alt ?? ""}
                  width={photo.image.width ?? undefined}
                  height={photo.image.height ?? undefined}
                  loading="lazy"
                  decoding="async"
                />
                <Caption photo={photo} />
              </figure>
              <nav className="c-photo-gallery__lightbox-nav" aria-label={`Photo ${i + 1} of ${total}`}>
                {i > 0 ? <a href={`#${view(i - 1)}`}>Previous<span className="bc-visually-hidden"> photo</span></a> : null}
                <span>{`${i + 1} / ${total}`}</span>
                {i < total - 1 ? <a href={`#${view(i + 1)}`}>Next<span className="bc-visually-hidden"> photo</span></a> : null}
                <a href={`#${anchor(i)}`} className="c-photo-gallery__close">
                  Close<span className="bc-visually-hidden"> the larger photo</span>
                </a>
              </nav>
            </section>
          ))
        : null}
    </section>
  );
}

export const photoGalleryComponent = defineComponent<GalleryProps, GalleryData>({
  type: "photo-gallery",
  name: "Photo gallery",
  description: "A gallery's photos as a grid, masonry or carousel, opening larger in a lightbox. On a Photo gallery layout it can show that gallery.",
  schema: gallerySchema,
  defaults: { gallery: "", heading: "", layout: "grid", lightbox: true, showCaptions: true },
  fields: [
    { name: "gallery", label: "Gallery", kind: "content", contentType: "photo-gallery", emptyLabel: "The gallery this Photo gallery layout shows" },
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "grid", label: "Grid: square thumbnails" },
        { value: "masonry", label: "Masonry: columns, each photo its own shape" },
        { value: "carousel", label: "Carousel: one row, scrolled sideways" },
      ],
    },
    { name: "lightbox", label: "Open photos larger when chosen (lightbox)", kind: "checkbox" },
    { name: "showCaptions", label: "Show captions and credits", kind: "checkbox" },
  ],
  async load({ gallery }, context) {
    const found: SitePhotoGallery | null = gallery
      ? isUuid(gallery)
        ? await liveGalleryById(context.db, context.artistId, gallery)
        : null
      : shownGallery(context);
    if (!found) return null;
    const media = await loadArtistMedia(context.db, context.artistId, found.photos.map((p) => p.media));
    const photos = found.photos.flatMap((photo) => {
      const item = media.get(photo.media);
      // A photo deleted from the media library (or no longer an image) simply drops out.
      return item?.kind === "image" ? [{ image: resolveMedia(item), caption: photo.caption, credit: photo.credit }] : [];
    });
    return { id: found.id, title: found.title, photos };
  },
  classNames: [
    { selector: ".c-photo-gallery", description: "Photo gallery: the whole gallery" },
    { selector: ".c-photo-gallery--grid, .c-photo-gallery--masonry, .c-photo-gallery--carousel", description: "Photo gallery: its layout setting" },
    { selector: ".c-photo-gallery__heading", description: "Photo gallery: its heading" },
    { selector: ".c-photo-gallery__items", description: "Photo gallery: the photos" },
    { selector: ".c-photo-gallery__item", description: "Photo gallery: one photo, with its caption" },
    { selector: ".c-photo-gallery__open", description: "Photo gallery: the link opening a photo larger" },
    { selector: ".c-photo-gallery__credit", description: "Photo gallery: who took a photo" },
    { selector: ".c-photo-gallery__lightbox", description: "Photo gallery: one photo opened larger" },
    { selector: ".c-photo-gallery__lightbox-nav", description: "Photo gallery: the Previous, Next and Close links of the larger view" },
    { selector: ".c-photo-gallery__close", description: "Photo gallery: the Close link of the larger view" },
  ],
  css: `.c-photo-gallery {
  max-width: 1200px;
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
.c-photo-gallery--carousel .c-photo-gallery__items {
  display: flex;
  gap: var(--bc-space-2);
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  padding-block-end: var(--bc-space-2);
}
.c-photo-gallery--carousel .c-photo-gallery__item {
  flex: 0 0 min(30rem, 85%);
  scroll-snap-align: start;
}
.c-photo-gallery__lightbox {
  display: none;
}
.c-photo-gallery__lightbox:target {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--bc-space-2);
  padding: var(--bc-space-3);
  background: var(--bc-color-background);
  color: var(--bc-color-text);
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
.c-photo-gallery__lightbox-nav a {
  display: inline-block;
  min-height: 2.75rem;
  padding: var(--bc-space-1) var(--bc-space-2);
}`,
  render: PhotoGallery,
});

const headerSchema = z.object({ showCount: z.boolean() });
type HeaderProps = z.infer<typeof headerSchema>;

/** The gallery's title as the Page's main heading, with its date and how many photos it has. */
export function PhotoGalleryHeader({ showCount, data }: HeaderProps & { data: SitePhotoGallery | null }) {
  if (!data) return null;
  return (
    <header className="c-photo-gallery-header">
      <h1>{data.title}</h1>
      <p className="c-photo-gallery-header__meta">
        <time dateTime={data.date}>{formatSiteDay(data.date)}</time>
        {showCount ? `, ${photoCount(data.photos.length)}` : ""}
      </p>
    </header>
  );
}

export const photoGalleryHeaderComponent = defineComponent<HeaderProps, SitePhotoGallery | null>({
  type: "photo-gallery-header",
  name: "Photo gallery: title and date",
  description: "The gallery's title, date and how many photos it has.",
  detailOf: "photo-gallery",
  schema: headerSchema,
  defaults: { showCount: true },
  fields: [{ name: "showCount", label: "Show how many photos", kind: "checkbox" }],
  load: async (_, context) => shownGallery(context),
  classNames: [
    { selector: ".c-photo-gallery-header", description: "Photo gallery title and date (Detail layout): the whole header" },
    { selector: ".c-photo-gallery-header h1", description: "Photo gallery title and date: the title" },
    { selector: ".c-photo-gallery-header__meta", description: "Photo gallery title and date: its date and photo count" },
  ],
  css: `.c-photo-gallery-header {
  max-width: 1200px;
  margin: var(--bc-space-4) auto var(--bc-space-3);
  padding-inline: var(--bc-space-3);
}
.c-photo-gallery-header__meta {
  margin-block-start: var(--bc-space-1);
  color: var(--bc-color-muted-text);
}`,
  render: PhotoGalleryHeader,
});

const listSchema = z.object({ heading: z.string().trim().max(200), pageSize: z.number().int().min(1).max(50) });
type ListProps = z.infer<typeof listSchema>;
type ListedGallery = { id: string; title: string; date: string; photoCount: number; href: string | null; cover: ResolvedMedia | null };
type ListData = PagedData & { galleries: ListedGallery[]; basePath: string };

/** The photo gallery list: the Artist's galleries, newest first, a page at a time, each with its cover and photo count. */
export function PhotoGalleryList({ heading, data }: ListProps & { data: ListData }) {
  const { galleries, paging } = data;
  const Heading = heading ? ("h3" as const) : ("h2" as const);
  return (
    <section className="c-photo-gallery-list" aria-label={heading ? undefined : "Photo galleries"}>
      {heading ? <h2 className="c-photo-gallery-list__heading">{heading}</h2> : null}
      {galleries.length === 0 ? (
        <p className="c-photo-gallery-list__empty">No photo galleries yet.</p>
      ) : (
        <ul className="c-photo-gallery-list__items">
          {galleries.map((gallery) => (
            <li key={gallery.id} className="c-photo-gallery-list__item">
              {gallery.cover ? (
                // Decorative: the linked title beside it says what the gallery is.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="c-photo-gallery-list__cover"
                  src={gallery.cover.src}
                  srcSet={gallery.cover.srcSet}
                  sizes="(min-width: 40rem) 20rem, 100vw"
                  alt=""
                  width={gallery.cover.width ?? undefined}
                  height={gallery.cover.height ?? undefined}
                  loading="lazy"
                  decoding="async"
                />
              ) : null}
              <Heading className="c-photo-gallery-list__title">{gallery.href ? <a href={gallery.href}>{gallery.title}</a> : gallery.title}</Heading>
              <p className="c-photo-gallery-list__meta">
                <time dateTime={gallery.date}>{formatSiteDay(gallery.date)}</time>
                {`, ${photoCount(gallery.photoCount)}`}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Pager basePath={data.basePath} pageNumber={paging.pageNumber} pageCount={paging.pageCount} label={heading ? `${heading}: pages` : "Photo gallery pages"} />
    </section>
  );
}

export const photoGalleryListComponent = defineComponent<ListProps, ListData>({
  type: "photo-gallery-list",
  name: "Photo gallery list",
  description: "The Artist's Photo galleries, newest first, with covers and photo counts, a page at a time.",
  schema: listSchema,
  defaults: { heading: "Photos", pageSize: 12 },
  fields: [
    { name: "heading", label: "Heading", kind: "text", hint: "Optional." },
    { name: "pageSize", label: "Galleries per page", kind: "number", hint: "From 1 to 50." },
  ],
  async load({ pageSize }, context) {
    const { offset, limit } = pageWindow(0, pageSize, context.pageNumber);
    const found = await liveGalleries(context.db, context.artistId, { limit, offset });
    const covers = await loadArtistMedia(
      context.db,
      context.artistId,
      found.galleries.map((g) => g.coverMedia).filter((id): id is string => !!id),
    );
    const pattern = context.detailPatterns["photo-gallery"];
    const { pageCount } = pageWindow(found.total, pageSize, context.pageNumber);
    return {
      galleries: found.galleries.map((g) => {
        const cover = g.coverMedia ? covers.get(g.coverMedia) : undefined;
        return {
          id: g.id,
          title: g.title,
          date: g.date,
          photoCount: g.photoCount,
          href: pattern ? fillUrlPattern(pattern, { slug: g.slug, date: middayOf(g.date) }) : null,
          cover: cover?.kind === "image" ? resolveMedia(cover) : null,
        };
      }),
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
  ],
  css: `.c-photo-gallery-list {
  max-width: 1200px;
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
}`,
  render: PhotoGalleryList,
});

