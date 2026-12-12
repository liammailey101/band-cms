import type { MediaKind } from "@/db/schema";

/** What the media browser and a media field show of one item; safe to send to the browser. */
export type MediaSummary = {
  id: string;
  title: string;
  kind: MediaKind;
  filename: string;
  /** "820 KB" */
  size: string;
  width: number | null;
  height: number | null;
  altText: string | null;
  caption: string | null;
  credit: string | null;
  needsAltText: boolean;
  /** A small copy for the grid; null for anything but images. */
  thumbnail: string | null;
  /** A large copy (images) or the file itself (video and audio), for the preview; null for other files. */
  preview: string | null;
  /** The item in the media library, where everything about it is edited. */
  href: string;
};

/** One page of the media browser. */
export type MediaBrowsePage = { items: MediaSummary[]; page: number; pageCount: number; total: number; first: number; last: number; tags: { name: string; count: number }[] };

/** A narrower set of one kind of media: WebVTT captions files (of `file`). */
export type MediaFormat = "captions";

/** What a form's media fields need: the items already chosen, where the media browser finds the rest, and where it uploads new ones. */
export type MediaPickerOptions = { chosen: MediaSummary[]; browse: string; upload?: string };

/** The words for choosing media of each kind. */
export const MEDIA_KIND_WORDS: Record<MediaKind | MediaFormat, { one: string; many: string }> = {
  captions: { one: "captions file", many: "captions files" },
  image: { one: "photo", many: "photos" },
  video: { one: "video", many: "videos" },
  audio: { one: "audio file", many: "audio files" },
  file: { one: "file", many: "files" },
};
