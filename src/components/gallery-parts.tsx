import { z } from "zod";
import { formatSiteDay } from "../content/dates";
import { MAX_GALLERY_PREVIEWS as MAX_PREVIEWS } from "../content/gallery-previews";
import type { SettingsField } from "./definition";
import { focusStyle } from "./media";

/**
 * What Photo galleries and Video galleries share. Their Detail layouts'
 * headers: the title, date, count and description. Their lists: how each shows
 * its galleries (plain, or as framed cards the whole of which opens the
 * gallery), whether dates show, whether galleries with nothing in them yet
 * are left out, the small previews under each cover, and the empty text.
 */

export const GALLERY_LIST_LAYOUTS = ["plain", "cards", "list"] as const;


export const galleryListSettings = {
  layout: z.enum(GALLERY_LIST_LAYOUTS).default("plain"),
  /** The first gallery on the first page across the whole row, larger than the rest. */
  featureFirst: z.boolean().default(false),
  showDates: z.boolean().default(true),
  hideEmpty: z.boolean().default(false),
  previews: z.number().int().min(0).max(MAX_PREVIEWS).default(0),
  emptyText: z.string().trim().max(200).default(""),
};

/** The settings fields for `galleryListSettings`; `items` names what a gallery holds ("photos", "videos"). */
export function galleryListFields(items: string): SettingsField[] {
  return [
    {
      name: "layout",
      label: "Layout",
      kind: "select",
      options: [
        { value: "plain", label: "Plain: cover, title and details" },
        { value: "cards", label: "Cards: each gallery framed, the whole card opening it" },
        { value: "list", label: "List: one gallery to a row" },
      ],
    },
    { name: "featureFirst", label: "Feature the first gallery", kind: "checkbox", hint: "On the first page, the first gallery takes the whole row." },
    { name: "showDates", label: "Show dates", kind: "checkbox" },
    { name: "hideEmpty", label: `Leave out galleries with no ${items} yet`, kind: "checkbox" },
    { name: "previews", label: `Small previews under each cover`, kind: "number", hint: `From 0 to ${MAX_PREVIEWS}: the gallery's next ${items}, then how many more there are.` },
    { name: "emptyText", label: "Text when there are no galleries", kind: "text", hint: "Optional." },
  ];
}

export type GalleryPreview = { src: string; srcSet?: string; focus?: string | null };

/** The small previews under a gallery's cover, then "+N" for the rest. Decorative: the card's text says how many items there are. */
export function GalleryPreviews({ block, previews, more }: { block: string; previews: GalleryPreview[]; more: number }) {
  if (previews.length === 0) return null;
  return (
    <div className={`${block}__previews`} aria-hidden="true">
      {previews.map((preview, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} className={`${block}__preview`} style={focusStyle(preview)} src={preview.src} srcSet={preview.srcSet} sizes="3rem" alt="" width={48} height={48} loading="lazy" decoding="async" />
      ))}
      {more > 0 ? <span className={`${block}__more`}>{`+${more}`}</span> : null}
    </div>
  );
}

/** How many items a card's "+N" counts: those after the cover and previews. */
export function moreThanShown(count: number, shownPreviews: number) {
  return shownPreviews === 0 ? 0 : Math.max(0, count - 1 - shownPreviews);
}

/** A gallery's date (when shown) and how many items it has, as its list and header show them: "1 May 1979, 12 photos". */
export function DateAndCount({ date, count }: { date: string | null; count: string }) {
  return (
    <>
      {date ? <time dateTime={date}>{formatSiteDay(date)}</time> : null}
      {date && count ? ", " : ""}
      {count}
    </>
  );
}

export const galleryHeaderSchema = z.object({
  showCount: z.boolean(),
  showDescription: z.boolean().default(true),
  showDate: z.boolean().default(true),
  metaFirst: z.boolean().default(false),
});
export type GalleryHeaderProps = z.infer<typeof galleryHeaderSchema>;

export const GALLERY_HEADER_DEFAULTS: GalleryHeaderProps = { showCount: true, showDescription: true, showDate: true, metaFirst: false };

export function galleryHeaderFields(items: string): SettingsField[] {
  return [
    { name: "showCount", label: `Show how many ${items}`, kind: "checkbox" },
    { name: "showDate", label: "Show the gallery's date", kind: "checkbox" },
    { name: "metaFirst", label: "Date and count above the title", kind: "checkbox" },
    { name: "showDescription", label: "Show the gallery's description", kind: "checkbox" },
  ];
}

/** A gallery's title as the Page's main heading, with its date, how many items it has (`count`, such as "12 photos"), and its description. */
export function GalleryHeader({
  block,
  gallery,
  count,
  showCount,
  showDescription,
  showDate,
  metaFirst,
}: GalleryHeaderProps & { block: string; gallery: { title: string; date: string; description: string }; count: string }) {
  const shownCount = showCount ? count : "";
  const meta =
    showDate || shownCount ? (
      <p className={`${block}__meta`}>
        <DateAndCount date={showDate ? gallery.date : null} count={shownCount} />
      </p>
    ) : null;
  return (
    <header className={metaFirst ? `${block} ${block}--meta-first` : block}>
      {metaFirst ? meta : null}
      <h1>{gallery.title}</h1>
      {metaFirst ? null : meta}
      {showDescription && gallery.description ? <p className={`${block}__description`}>{gallery.description}</p> : null}
    </header>
  );
}

export function galleryListClassNames(block: string, name: string) {
  return [
    { selector: `.${block}--plain, .${block}--cards, .${block}--list`, description: `${name}: its layout setting` },
    { selector: `.${block}__item--feature`, description: `${name}: the featured first gallery (Feature the first gallery)` },
    { selector: `.${block}__previews`, description: `${name}: the small previews under a cover` },
    { selector: `.${block}__preview`, description: `${name}: one small preview` },
    { selector: `.${block}__more`, description: `${name}: how many more there are, after the previews` },
  ];
}

/**
 * How a list shows its gallery at `index`: its class, and its cover's sizes.
 * With `featureFirst`, the first gallery on the first page is the feature,
 * across the whole row.
 */
export function listItem(block: string, { featureFirst, pageNumber }: { featureFirst: boolean; pageNumber: number }, index: number) {
  const feature = featureFirst && pageNumber === 1 && index === 0;
  return feature
    ? { className: `${block}__item ${block}__item--feature`, coverSizes: "(min-width: 60rem) 60rem, 100vw" }
    : { className: `${block}__item`, coverSizes: "(min-width: 40rem) 20rem, 100vw" };
}

export function galleryListCss(block: string) {
  return `.${block}--list .${block}__items {
  grid-template-columns: 1fr;
}
.${block}__item--feature {
  grid-column: 1 / -1;
}
.${block}__item--feature .${block}__cover {
  aspect-ratio: 16 / 9;
}
.${block}__previews {
  display: flex;
  gap: var(--bc-space-1);
  margin-block: var(--bc-space-1);
}
.${block}__preview,
.${block}__more {
  width: 3rem;
  height: 3rem;
  object-fit: cover;
  border-radius: var(--bc-radius);
}
.${block}__more {
  display: grid;
  place-items: center;
  background: var(--bc-color-surface);
  font-size: 0.75em;
}
.${block}--cards .${block}__item {
  position: relative;
  padding: var(--bc-space-2);
  border-radius: var(--bc-radius);
  background: var(--bc-color-surface);
}
.${block}--cards .${block}__title a::after {
  content: "";
  position: absolute;
  inset: 0;
}`;
}
