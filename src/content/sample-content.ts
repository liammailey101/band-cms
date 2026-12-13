import { and, eq, isNotNull, lte } from "drizzle-orm";
import sharp from "sharp";
import type { Db } from "../db/client";
import { gigs, media, newsPosts, photoGalleries, releases, songs, videoGalleries, type ContentType } from "../db/schema";
import type { SiteNewsPost } from "./news-public";
import type { SiteGig } from "./gigs-public";
import type { SiteRelease } from "./releases-public";
import type { SiteGallerySummary } from "./photo-galleries-public";
import type { SiteVideoGallerySummary } from "./video-galleries-public";
import type { SiteSongSummary } from "./songs-public";

/**
 * Sample content (CONTEXT.md): obviously fake items that fill a list
 * Component in previews while its Artist has nothing of that type live yet,
 * so a new Site looks complete while it is designed. Made up here on every
 * preview, never stored, never shown on a live Site.
 */

type Reader = Pick<Db, "select">;

/** What previews need to know to decide on Sample content. */
export type SampleContext = { db: Reader; artistId: string; now: Date; isPreview?: boolean };

/** How many made-up items a list shows at most: enough to show its layout, never a long scroll. */
export const MOST_SAMPLES = 6;

const LOREM = [
  "Lorem ipsum dolor sit amet",
  "Consectetur adipiscing elit",
  "Sed do eiusmod tempor",
  "Ut enim ad minim veniam",
  "Duis aute irure dolor",
  "Excepteur sint occaecat",
];
const SUMMARY = "Sample text: lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt.";

/**
 * The made-up pictures Sample content shows: fixed ids that are never a real
 * media item's (random v4 ids never have these), each served as a plain grey
 * picture (`samplePicture`).
 */
export const SAMPLE_IMAGE_IDS = [1, 2, 3].map((n) => `00000000-0000-4000-8000-5a3913e0000${n}`);

export function isSampleImage(id: string) {
  return SAMPLE_IMAGE_IDS.includes(id);
}

const sampleImage = (n: number) => SAMPLE_IMAGE_IDS[n % SAMPLE_IMAGE_IDS.length]!;

const SAMPLE_WIDTHS = [640, 1280];

/** A sample picture as a media library row, so Components resolve and show it like any other image. */
export function sampleMediaRow(id: string, artistId: string): typeof media.$inferSelect {
  return {
    id,
    artistId,
    kind: "image",
    title: "Sample picture",
    filename: "sample.webp",
    contentType: "image/webp",
    size: 0,
    width: 1280,
    height: 853,
    altText: "Sample picture",
    decorative: false,
    caption: "",
    credit: "",
    variants: SAMPLE_WIDTHS,
    webCopy: false,
    contentHash: null,
    fileVersion: 1,
    focalX: null,
    focalY: null,
    uploadedBy: null,
    createdAt: new Date(0),
  };
}

const pictures = new Map<number, Promise<Buffer>>();

/** A plain grey WebP picture `width` pixels wide, for a sample picture's resized copy. */
export function samplePicture(width: number): Promise<Buffer> | null {
  if (!SAMPLE_WIDTHS.includes(width)) return null;
  let made = pictures.get(width);
  if (!made) {
    made = sharp({ create: { width, height: Math.round((width * 2) / 3), channels: 3, background: "#9a9a9a" } }).webp().toBuffer();
    pictures.set(width, made);
  }
  return made;
}

/** Whether the Artist has anything of this type live on its Sites now. */
export async function hasLiveContent(db: Reader, artistId: string, type: ContentType, now: Date): Promise<boolean> {
  const first = async (table: typeof gigs | typeof releases | typeof photoGalleries | typeof videoGalleries | typeof songs) =>
    (await db.select({ id: table.id }).from(table).where(and(eq(table.artistId, artistId), isNotNull(table.publishedAt))).limit(1)).length > 0;
  switch (type) {
    case "news":
      return (
        (
          await db
            .select({ id: newsPosts.id })
            .from(newsPosts)
            .where(and(eq(newsPosts.artistId, artistId), isNotNull(newsPosts.publishedAt), lte(newsPosts.publishedAt, now)))
            .limit(1)
        ).length > 0
      );
    case "gig":
      return first(gigs);
    case "release":
      return first(releases);
    case "photo-gallery":
      return first(photoGalleries);
    case "video-gallery":
      return first(videoGalleries);
    case "song":
      return first(songs);
  }
}

/**
 * Whether a list Component that found `found` items should show Sample
 * content instead: only in a preview, only when it found nothing, and only
 * while the Artist has nothing of `type` live at all (so a filter that
 * matches nothing still shows the list's own empty message).
 */
export async function showSamples(context: SampleContext, type: ContentType, found: number): Promise<boolean> {
  return context.isPreview === true && found === 0 && !(await hasLiveContent(context.db, context.artistId, type, context.now));
}

const sampleId = (type: string, n: number) => `00000000-0000-4000-8000-5a3${type}${String(n).padStart(6, "0")}`;
const count = (n: number) => Math.max(0, Math.min(n, MOST_SAMPLES));
const day = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

export function sampleNewsPosts(n: number, now: Date): SiteNewsPost[] {
  return Array.from({ length: count(n) }, (_, i) => ({
    id: sampleId("001", i),
    slug: `sample-news-${i + 1}`,
    title: `Sample news: ${LOREM[i % LOREM.length]}`,
    summary: SUMMARY,
    author: "",
    body: [{ type: "paragraph", text: SUMMARY }],
    coverImage: sampleImage(i),
    tags: [],
    publishedAt: new Date(now.getTime() - (i + 1) * 3 * 86_400_000),
  }));
}

const VENUES = [
  ["Sample Hall", "Belfast"],
  ["Lorem Arms", "Derry"],
  ["Ipsum Rooms", "Glasgow"],
  ["Dolor Theatre", "Manchester"],
  ["Amet Club", "Leeds"],
  ["Elit Ballroom", "London"],
] as const;

/** Made-up Gigs: upcoming ones from a week ahead, or past ones going back from a month ago. */
export function sampleGigs(n: number, now: Date, when: "upcoming" | "past" = "upcoming"): SiteGig[] {
  return Array.from({ length: count(n) }, (_, i) => {
    const [venue, city] = VENUES[i % VENUES.length]!;
    return {
      id: sampleId("002", i),
      slug: `sample-gig-${i + 1}`,
      date: day(now, when === "upcoming" ? 7 + i * 9 : -30 - i * 9),
      time: "20:00",
      venue: `${venue} (sample)`,
      city,
      country: "UK",
      ticketUrl: null,
      status: "on-sale",
      supportActs: [],
      setList: [],
      galleryUrl: null,
    };
  });
}

const RELEASE_TYPES = ["album", "single", "ep"] as const;

export function sampleReleases(n: number, now: Date): SiteRelease[] {
  return Array.from({ length: count(n) }, (_, i) => ({
    id: sampleId("003", i),
    slug: `sample-release-${i + 1}`,
    title: `Sample release: ${LOREM[i % LOREM.length]}`,
    type: RELEASE_TYPES[i % RELEASE_TYPES.length]!,
    releaseDate: day(now, -60 - i * 120),
    label: "Sample Records",
    artwork: sampleImage(i),
    tracks: [
      { title: "Sample track one", length: "3:30", lyrics: "" },
      { title: "Sample track two", length: "4:05", lyrics: "" },
    ],
    streamingLinks: {},
    buyLinks: [],
    smartLink: null,
    preSaveLink: null,
    story: [{ type: "paragraph", text: SUMMARY }],
    credits: "",
    personnel: [],
  }));
}

export function samplePhotoGalleries(n: number, now: Date): SiteGallerySummary[] {
  return Array.from({ length: count(n) }, (_, i) => ({
    id: sampleId("004", i),
    slug: `sample-photos-${i + 1}`,
    title: `Sample gallery: ${LOREM[i % LOREM.length]}`,
    date: day(now, -14 - i * 30),
    coverMedia: sampleImage(i),
    photoCount: 12,
    previewMedia: [sampleImage(i + 1), sampleImage(i + 2), sampleImage(i + 3)],
  }));
}

export function sampleVideoGalleries(n: number, now: Date): SiteVideoGallerySummary[] {
  return Array.from({ length: count(n) }, (_, i) => ({
    id: sampleId("005", i),
    slug: `sample-videos-${i + 1}`,
    title: `Sample videos: ${LOREM[i % LOREM.length]}`,
    date: day(now, -14 - i * 30),
    description: SUMMARY,
    cover: sampleImage(i),
    videoCount: 3,
    firstVideos: [],
  }));
}

export function sampleSongs(n: number): SiteSongSummary[] {
  return Array.from({ length: count(n) }, (_, i) => ({
    id: sampleId("006", i),
    slug: `sample-song-${i + 1}`,
    title: `Sample song: ${LOREM[i % LOREM.length]}`,
    writers: "Sample writer",
    hasLyrics: false,
  }));
}
