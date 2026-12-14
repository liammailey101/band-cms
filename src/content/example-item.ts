import { SAMPLE_PICTURE_IDS, SAMPLE_VIDEO_REF } from "../components/media";
import type { GalleryVideo } from "../db/schema";

/**
 * The made-up item a Detail layout's preview shows while the Artist has
 * nothing of that type live (src/sites/resolve-path.ts: DETAIL_ITEMS), and
 * the Sample content (CONTEXT.md) it carries: sample pictures and videos
 * that only previews ever draw. Never stored, never shown on a live Site.
 */
export const EXAMPLE_ITEM_ID = "00000000-0000-0000-0000-000000000000";

export function isExampleItem(item: { id: string } | null | undefined) {
  return item?.id === EXAMPLE_ITEM_ID;
}

/** Sample text to fill a made-up item's words. */
export const SAMPLE_PARAGRAPHS = [
  "Sample text: lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
  "Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat. Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore.",
  "Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.",
];

/** The id of the nth sample picture. */
export const samplePictureId = (n: number) => SAMPLE_PICTURE_IDS[n % SAMPLE_PICTURE_IDS.length]!;

export function isSampleVideo(video: { ref: string }) {
  return video.ref.startsWith(SAMPLE_VIDEO_REF);
}

/** `n` sample videos, as a Video gallery holds them. */
export function sampleGalleryVideos(n: number): GalleryVideo[] {
  return Array.from({ length: n }, (_, i) => ({
    source: "youtube",
    ref: `${SAMPLE_VIDEO_REF}${i + 1}`,
    title: `Sample video ${i + 1}: lorem ipsum`,
    description: "Sample text: lorem ipsum dolor sit amet.",
    date: "",
    captions: null,
  }));
}
