import type { MediaKind } from "../db/schema";

/**
 * Media as a Component sees it when rendering: already checked to belong to
 * the Site's Artist, with addresses on the Site itself (`/_media/...`).
 */
export type ResolvedMedia = {
  id: string;
  kind: MediaKind;
  title: string;
  /** For images: what it shows, or "" when decorative. Null when it still needs alt text. */
  alt: string | null;
  width: number | null;
  height: number | null;
  /** The largest copy (images) or the file itself. */
  src: string;
  /** Images: every resized copy, for the browser to choose from. */
  srcSet: string;
  /** Images: words to show under it, and who to credit, where a Component shows them ("" when none). */
  caption: string;
  credit: string;
};

/** Finds media by id for a Component; null if it is gone or belongs to another Artist. */
export type MediaLookup = (id: unknown) => ResolvedMedia | null;

export const noMedia: MediaLookup = () => null;

/** Where a Site serves its media: the same host, so previews and custom domains just work. */
export function mediaUrl(id: string, file: string) {
  return `/_media/${id}/${file}`;
}

/** Where a Site serves the poster still of a YouTube video it shows (src/sites/video-thumbnail-route.ts). */
export function videoThumbnailUrl(youtubeId: string) {
  return `/_video-thumbnail/${youtubeId}`;
}

export function resolveMedia(item: {
  id: string;
  kind: MediaKind;
  title: string;
  altText: string | null;
  decorative: boolean;
  width: number | null;
  height: number | null;
  variants: number[];
  caption?: string;
  credit?: string;
}): ResolvedMedia {
  const image = item.kind === "image";
  const largest = item.variants[item.variants.length - 1];
  return {
    id: item.id,
    kind: item.kind,
    title: item.title,
    alt: image ? (item.decorative ? "" : item.altText) : item.title,
    width: item.width,
    height: item.height,
    src: image ? mediaUrl(item.id, `w${largest}.webp`) : mediaUrl(item.id, "original"),
    srcSet: image ? item.variants.map((w) => `${mediaUrl(item.id, `w${w}.webp`)} ${w}w`).join(", ") : "",
    caption: image ? (item.caption ?? "") : "",
    credit: image ? (item.credit ?? "") : "",
  };
}
