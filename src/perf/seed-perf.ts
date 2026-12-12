import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { gigs, media, mediaItemTags, mediaTags, newsPosts, photoGalleries, releases, sites, songs, videoGalleries } from "../db/schema";

/**
 * Undertones-sized Content for the performance benchmark (#148): about what the migrated Undertones
 * site holds, so timings and query counts mean something. Rows only: media files are not written,
 * so the benchmark measures pages, not image downloads.
 */
export const PERF_SIZES = { photos: 600, news: 300, gigs: 1000, releases: 40, songs: 110, photoGalleries: 30, photosPerGallery: 20, videoGalleries: 10 } as const;

const words = (n: number, seed: number) =>
  Array.from({ length: n }, (_, i) => ["Derry", "teenage", "kicks", "guitar", "stage", "crowd", "night", "song", "record", "tour", "punk", "summer"][(i * 7 + seed) % 12]).join(" ");
const paragraphs = (n: number, seed: number) => Array.from({ length: n }, (_, i) => ({ type: "paragraph", text: `${words(60, seed + i)}.` }));
const day = (offsetDays: number) => new Date(Date.UTC(1978, 0, 1) + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** Add the benchmark's Content to the Artist of the Site at `subdomain`. Run once on an empty Artist. */
export async function seedPerfContent(db: Db, subdomain: string) {
  const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.subdomain, subdomain));
  if (!site) throw new Error(`No Site with the address ${subdomain}`);
  const artistId = site.artistId;
  const now = new Date();

  const photoRows = await db
    .insert(media)
    .values(
      Array.from({ length: PERF_SIZES.photos }, (_, i) => ({
        artistId,
        kind: "image" as const,
        title: `Photo ${i + 1}`,
        filename: `photo-${i + 1}.jpg`,
        contentType: "image/jpeg",
        size: 250_000,
        width: 1600,
        height: 1067,
        variants: [320, 640, 1024, 1600],
        altText: `The band on stage, photo ${i + 1}`,
      })),
    )
    .returning({ id: media.id });
  const photos = photoRows.map((p) => p.id);
  const [tag] = await db.insert(mediaTags).values({ artistId, name: "live" }).onConflictDoUpdate({ target: [mediaTags.artistId, mediaTags.name], set: { name: "live" } }).returning();
  await db.insert(mediaItemTags).values(photos.map((mediaId) => ({ mediaId, tagId: tag.id }))).onConflictDoNothing();

  for (const part of chunks(Array.from({ length: PERF_SIZES.news }, (_, i) => ({
    artistId,
    slug: `perf-news-${i + 1}`,
    title: `News ${i + 1}: ${words(6, i)}`,
    summary: words(20, i),
    body: [...paragraphs(6, i), { type: "image", media: photos[i % photos.length] }],
    coverImage: photos[(i * 3) % photos.length],
    tags: i % 10 === 0 ? ["live review"] : [],
    publishedAt: new Date(now.getTime() - (i + 1) * 3 * 86_400_000),
  })))) await db.insert(newsPosts).values(part);

  for (const part of chunks(Array.from({ length: PERF_SIZES.gigs }, (_, i) => ({
    artistId,
    slug: `perf-gig-${i + 1}`,
    date: i < 20 ? new Date(now.getTime() + (i + 1) * 14 * 86_400_000).toISOString().slice(0, 10) : day(i * 17),
    venue: `Venue ${i % 150}`,
    city: ["Derry", "Belfast", "London", "Dublin", "Glasgow", "Manchester"][i % 6],
    country: "UK",
    status: i < 20 ? ("on-sale" as const) : ("sold-out" as const),
    ticketUrl: i < 20 ? "https://tickets.example/gig" : null,
    supportActs: [],
    setList: i % 5 === 0 ? ["Teenage Kicks", "Jimmy Jimmy", "My Perfect Cousin"] : [],
    publishedAt: now,
  })))) await db.insert(gigs).values(part);

  for (const part of chunks(Array.from({ length: PERF_SIZES.releases }, (_, i) => ({
    artistId,
    slug: `perf-release-${i + 1}`,
    title: `Release ${i + 1}`,
    type: (["album", "single", "ep"] as const)[i % 3],
    releaseDate: day(i * 200),
    artwork: photos[i],
    tracks: Array.from({ length: 12 }, (_, t) => ({ title: `Song ${((i * 12 + t) % PERF_SIZES.songs) + 1}`, length: "3:00", lyrics: "" })),
    publishedAt: now,
  })))) await db.insert(releases).values(part);

  for (const part of chunks(Array.from({ length: PERF_SIZES.songs }, (_, i) => ({
    artistId,
    slug: `perf-song-${i + 1}`,
    title: `Song ${i + 1}`,
    writers: "John O'Neill",
    notes: paragraphs(2, i),
    lyrics: words(120, i),
    publishedAt: now,
  })))) await db.insert(songs).values(part);

  for (const part of chunks(Array.from({ length: PERF_SIZES.photoGalleries }, (_, i) => ({
    artistId,
    slug: `perf-gallery-${i + 1}`,
    title: `Gallery ${i + 1}`,
    date: day(i * 300),
    cover: photos[i * PERF_SIZES.photosPerGallery],
    photos: Array.from({ length: PERF_SIZES.photosPerGallery }, (_, p) => ({ media: photos[(i * PERF_SIZES.photosPerGallery + p) % photos.length], caption: "", credit: "" })),
    publishedAt: now,
  })))) await db.insert(photoGalleries).values(part);

  for (const part of chunks(Array.from({ length: PERF_SIZES.videoGalleries }, (_, i) => ({
    artistId,
    slug: `perf-videos-${i + 1}`,
    title: `Videos ${i + 1}`,
    date: day(i * 900),
    description: "",
    videos: Array.from({ length: 6 }, (_, v) => ({ source: "youtube" as const, ref: `perfvid${String(i * 6 + v).padStart(3, "0")}`, title: `Video ${v + 1}`, description: "", captions: null })),
    publishedAt: now,
  })))) await db.insert(videoGalleries).values(part);
  return { artistId };
}

/** Rows in batches of 200, to keep each insert's parameters under Postgres's limit. */
function chunks<T>(rows: T[]): T[][] {
  return Array.from({ length: Math.ceil(rows.length / 200) }, (_, i) => rows.slice(i * 200, i * 200 + 200));
}
