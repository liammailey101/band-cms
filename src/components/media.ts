import type { MediaKind } from "../db/schema";
import type { CSSProperties } from "react";
import { WEB_COPY_FILE } from "../media/web-copy";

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
  /** The largest copy (images), the web copy (WAV and FLAC audio) or the file itself. */
  src: string;
  /** Images: every resized copy, for the browser to choose from. */
  srcSet: string;
  /** Images: words to show under it, and who to credit, where a Component shows them ("" when none). */
  caption: string;
  credit: string;
  /** Images: the part to keep in view where a Component crops it, as a CSS position ("20% 75%"); null for the middle. */
  focus: string | null;
};

/** Finds media by id for a Component; null if it is gone or belongs to another Artist. */
export type MediaLookup = (id: unknown) => ResolvedMedia | null;

export const noMedia: MediaLookup = () => null;

/** Where a Site serves its media: the same host, so previews and custom domains just work. A replaced file's `version` makes a new address. */
export function mediaUrl(id: string, file: string, version = 1) {
  return `/_media/${id}/${file}${version > 1 ? `?v=${version}` : ""}`;
}

/** Whether a media address's `?v=` (`v`, none for the first) names the file's current version (see mediaUrl). */
export function isCurrentMediaVersion(v: string | null, fileVersion: number) {
  return (v ?? "1") === String(fileVersion);
}

/** The style that keeps an image's focal point in view where Site CSS crops it (the reset sets `object-position` from it). */
export function focusStyle(media: { focus?: string | null } | null | undefined) {
  return media?.focus ? ({ "--bc-focus": media.focus } as CSSProperties) : undefined;
}

/** Where a Site serves the poster still of a YouTube video it shows (src/sites/video-thumbnail-route.ts). */
export function videoThumbnailUrl(youtubeId: string) {
  return `/_video-thumbnail/${youtubeId}`;
}

/** The stored file Sites play of an audio or video item: the web copy where there is one (src/media/audio-copy.ts), else the original. */
export function playedFile(item: { webCopy?: boolean }) {
  return item.webCopy ? WEB_COPY_FILE : "original";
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
  /** Audio: a web-friendly MP3 copy is stored, which Sites play instead of a WAV or FLAC original. */
  webCopy?: boolean;
  caption?: string;
  credit?: string;
  fileVersion?: number;
  focalX?: number | null;
  focalY?: number | null;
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
    src: image ? mediaUrl(item.id, `w${largest}.webp`, item.fileVersion) : mediaUrl(item.id, playedFile(item), item.fileVersion),
    srcSet: image ? item.variants.map((w) => `${mediaUrl(item.id, `w${w}.webp`, item.fileVersion)} ${w}w`).join(", ") : "",
    caption: image ? (item.caption ?? "") : "",
    credit: image ? (item.credit ?? "") : "",
    focus: image && item.focalX != null && item.focalY != null ? `${item.focalX}% ${item.focalY}%` : null,
  };
}
