import { z } from "zod";
import type { SettingsField } from "./definition";

/**
 * What the Photo gallery list and Video gallery list share: how each shows
 * its galleries (plain, or as framed cards the whole of which opens the
 * gallery), whether dates show, whether galleries with nothing in them yet
 * are left out, the small previews under each cover, and the empty text.
 */

export const GALLERY_LIST_LAYOUTS = ["plain", "cards"] as const;

/** Previews a card can show under its cover, after the first item (which is the cover). */
export const MAX_PREVIEWS = 3;

export const galleryListSettings = {
  layout: z.enum(GALLERY_LIST_LAYOUTS).default("plain"),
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
      ],
    },
    { name: "showDates", label: "Show dates", kind: "checkbox" },
    { name: "hideEmpty", label: `Leave out galleries with no ${items} yet`, kind: "checkbox" },
    { name: "previews", label: `Small previews under each cover`, kind: "number", hint: `From 0 to ${MAX_PREVIEWS}: the gallery's next ${items}, then how many more there are.` },
    { name: "emptyText", label: "Text when there are no galleries", kind: "text", hint: "Optional." },
  ];
}

export type GalleryPreview = { src: string; srcSet?: string };

/** The small previews under a gallery's cover, then "+N" for the rest. Decorative: the card's text says how many items there are. */
export function GalleryPreviews({ block, previews, more }: { block: string; previews: GalleryPreview[]; more: number }) {
  if (previews.length === 0) return null;
  return (
    <div className={`${block}__previews`} aria-hidden="true">
      {previews.map((preview, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={i} className={`${block}__preview`} src={preview.src} srcSet={preview.srcSet} sizes="3rem" alt="" width={48} height={48} loading="lazy" decoding="async" />
      ))}
      {more > 0 ? <span className={`${block}__more`}>{`+${more}`}</span> : null}
    </div>
  );
}

/** How many items a card's "+N" counts: those after the cover and previews. */
export function moreThanShown(count: number, previews: number) {
  return previews === 0 ? 0 : Math.max(0, count - 1 - previews);
}

export function galleryListClassNames(block: string, name: string) {
  return [
    { selector: `.${block}--plain, .${block}--cards`, description: `${name}: its layout setting` },
    { selector: `.${block}__previews`, description: `${name}: the small previews under a cover` },
    { selector: `.${block}__preview`, description: `${name}: one small preview` },
    { selector: `.${block}__more`, description: `${name}: how many more there are, after the previews` },
  ];
}

export function galleryListCss(block: string) {
  return `.${block}__previews {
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
