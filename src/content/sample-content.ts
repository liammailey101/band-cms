import type { SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { gigs, media, newsPosts, photoGalleries, releases, songs, videoGalleries, type ContentType, type ReleaseType } from "../db/schema";
import { isSamplePicture, SAMPLE_PICTURE_IDS } from "../components/media";
import { loadArtistMedia } from "../media/media";
import { liveNewsWhere, type SiteNewsPost } from "./news-public";
import { liveGigsWhere, type SiteGig } from "./gigs-public";
import { liveReleasesWhere, type SiteRelease } from "./releases-public";
import { livePhotoGalleriesWhere, type SiteGallerySummary } from "./photo-galleries-public";
import { liveVideoGalleriesWhere, type SiteVideoGallerySummary } from "./video-galleries-public";
import { liveSongsWhere, type SiteSongSummary } from "./songs-public";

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

const sampleImage = (n: number) => SAMPLE_PICTURE_IDS[n % SAMPLE_PICTURE_IDS.length]!;

/** A sample picture as a media library row, so Components resolve and show it like any other image (src/components/media.ts draws it). */
function sampleMediaRow(id: string, artistId: string): typeof media.$inferSelect {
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
    variants: [1280],
    webCopy: false,
    contentHash: null,
    fileVersion: 1,
    focalX: null,
    focalY: null,
    uploadedBy: null,
    createdAt: new Date(0),
  };
}

/**
 * The Artist's media a list Component shows, by id, as loadArtistMedia finds
 * it; in a preview, Sample content's pictures too. Only previews ever see
 * those, so saving Content never accepts one as a real picture.
 */
export async function loadListMedia(context: SampleContext, ids: string[]) {
  const found = await loadArtistMedia(context.db, context.artistId, ids);
  if (context.isPreview) for (const id of ids.filter(isSamplePicture)) found.set(id, sampleMediaRow(id, context.artistId));
  return found;
}

/** Each Content type's table and which of its rows the Artist's Sites show (the same rules as its `*-public.ts`). */
const LIVE: Record<ContentType, { table: typeof newsPosts | typeof gigs | typeof releases | typeof photoGalleries | typeof videoGalleries | typeof songs; where: (artistId: string, now: Date) => SQL | undefined }> = {
  news: { table: newsPosts, where: liveNewsWhere },
  gig: { table: gigs, where: liveGigsWhere },
  release: { table: releases, where: liveReleasesWhere },
  "photo-gallery": { table: photoGalleries, where: livePhotoGalleriesWhere },
  "video-gallery": { table: videoGalleries, where: liveVideoGalleriesWhere },
  song: { table: songs, where: liveSongsWhere },
};

/** Whether the Artist has anything of this type live on its Sites now. */
export async function hasLiveContent(db: Reader, artistId: string, type: ContentType, now: Date): Promise<boolean> {
  const { table, where } = LIVE[type];
  return (await db.select({ id: table.id }).from(table).where(where(artistId, now)).limit(1)).length > 0;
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

/** A made-up item's id: `kind` ("001" news ... "006" songs) keeps each type's apart. */
const sampleId = (kind: string, n: number) => `00000000-0000-4000-8000-5a3${kind}${String(n).padStart(6, "0")}`;
const sampleCount = (n: number) => Math.max(0, Math.min(n, MOST_SAMPLES));
const daysFrom = (now: Date, days: number) => new Date(now.getTime() + days * 86_400_000).toISOString().slice(0, 10);

export function sampleNewsPosts(n: number, now: Date): SiteNewsPost[] {
  return Array.from({ length: sampleCount(n) }, (_, i) => ({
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

/** Made-up Gigs: upcoming ones from a week ahead, past ones going back from a month ago, or past ones on this day in earlier years. */
export function sampleGigs(n: number, now: Date, when: "upcoming" | "past" | "on-this-day" = "upcoming"): SiteGig[] {
  return Array.from({ length: sampleCount(n) }, (_, i) => {
    const [venue, city] = VENUES[i % VENUES.length]!;
    return {
      id: sampleId("002", i),
      slug: `sample-gig-${i + 1}`,
      date: when === "on-this-day" ? `${now.getUTCFullYear() - 5 - i * 3}${daysFrom(now, 0).slice(4)}` : daysFrom(now, when === "upcoming" ? 7 + i * 9 : -30 - i * 9),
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

/** Made-up Releases, all of `type` when a list shows only one kind. */
export function sampleReleases(n: number, now: Date, type?: ReleaseType): SiteRelease[] {
  return Array.from({ length: sampleCount(n) }, (_, i) => ({
    id: sampleId("003", i),
    slug: `sample-release-${i + 1}`,
    title: `Sample release: ${LOREM[i % LOREM.length]}`,
    type: type ?? RELEASE_TYPES[i % RELEASE_TYPES.length]!,
    releaseDate: daysFrom(now, -60 - i * 120),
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
  return Array.from({ length: sampleCount(n) }, (_, i) => ({
    id: sampleId("004", i),
    slug: `sample-photos-${i + 1}`,
    title: `Sample gallery: ${LOREM[i % LOREM.length]}`,
    date: daysFrom(now, -14 - i * 30),
    coverMedia: sampleImage(i),
    photoCount: 12,
    previewMedia: [sampleImage(i + 1), sampleImage(i + 2), sampleImage(i + 3)],
  }));
}

export function sampleVideoGalleries(n: number, now: Date): SiteVideoGallerySummary[] {
  return Array.from({ length: sampleCount(n) }, (_, i) => ({
    id: sampleId("005", i),
    slug: `sample-videos-${i + 1}`,
    title: `Sample videos: ${LOREM[i % LOREM.length]}`,
    date: daysFrom(now, -14 - i * 30),
    description: SUMMARY,
    cover: sampleImage(i),
    videoCount: 3,
    firstVideos: [],
  }));
}

export function sampleSongs(n: number): SiteSongSummary[] {
  return Array.from({ length: sampleCount(n) }, (_, i) => ({
    id: sampleId("006", i),
    slug: `sample-song-${i + 1}`,
    title: `Sample song: ${LOREM[i % LOREM.length]}`,
    writers: "Sample writer",
    hasLyrics: false,
  }));
}
