import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { videoGalleries, type GalleryVideo } from "../db/schema";
import { parseVideoLink, type EmbeddedVideo } from "./video-links";

/**
 * Single videos picked from any of an Artist's published Video galleries,
 * for a Site's "Picked videos" Component (CONTEXT.md: Picked videos). Only
 * YouTube and Vimeo videos can be picked: a picked video plays from a poster
 * in a pop-up player.
 */

/** A picked video: what it is, with the title, description and date its gallery gives it. */
export type PickableVideo = EmbeddedVideo & { title: string; description: string; /** "1979-12-10", or "" for none. */ date: string };

type Reader = Pick<Db, "select">;

/**
 * Every YouTube and Vimeo video in the Artist's published Video galleries,
 * newest first: by the video's own date, else its gallery's; in gallery
 * order when dates match. A video in two galleries appears once, as the
 * newer gallery has it.
 */
export async function liveGalleryVideos(db: Reader, artistId: string): Promise<PickableVideo[]> {
  const rows = await db
    .select({ title: videoGalleries.title, date: videoGalleries.date, videos: videoGalleries.videos })
    .from(videoGalleries)
    .where(and(eq(videoGalleries.artistId, artistId), isNotNull(videoGalleries.publishedAt)))
    .orderBy(desc(videoGalleries.date), desc(videoGalleries.id));
  const seen = new Set<string>();
  const found: { video: PickableVideo; sortDate: string }[] = [];
  for (const gallery of rows) {
    gallery.videos.forEach((video: GalleryVideo, i) => {
      if (video.source === "upload" || seen.has(key(video))) return;
      seen.add(key(video));
      found.push({
        video: {
          source: video.source,
          ref: video.ref,
          title: video.title || `${gallery.title}: video ${i + 1}`,
          description: video.description,
          date: video.date ?? "",
        },
        sortDate: video.date || gallery.date,
      });
    });
  }
  // Array sort is stable, so equal dates keep gallery order.
  return found.sort((a, b) => (a.sortDate < b.sortDate ? 1 : a.sortDate > b.sortDate ? -1 : 0)).map((f) => f.video);
}

const key = (video: EmbeddedVideo | GalleryVideo) => `${video.source}:${video.ref}`;

/**
 * The videos to show: the picked links in their order (links naming no
 * video in a published gallery are skipped), else the newest `count`.
 */
export function pickVideos(videos: readonly PickableVideo[], picks: string, count: number): PickableVideo[] {
  const byKey = new Map(videos.map((video) => [key(video), video]));
  const picked = pickLinks(picks).flatMap((link) => byKey.get(key(link)) ?? []);
  return (picked.length > 0 ? picked : videos).slice(0, count);
}

/** The videos a "Picked videos" setting names, one link a line; blank lines ignored, a video named twice kept once. */
export function pickLinks(picks: string): EmbeddedVideo[] {
  const seen = new Set<string>();
  return picks.split("\n").flatMap((line) => {
    const video = line.trim() ? parseVideoLink(line) : null;
    if (!video || seen.has(key(video))) return [];
    seen.add(key(video));
    return [video];
  });
}

/** The lines of a "Picked videos" setting that name no YouTube or Vimeo video, so the settings form can refuse them. */
export function badPickLines(picks: string) {
  return picks
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !parseVideoLink(line));
}

/** Whether this YouTube video is in one of the Artist's published Video galleries: only those get poster images from the Site. */
export async function isLiveYouTubeVideo(db: Reader, artistId: string, id: string) {
  const [row] = await db
    .select({ id: videoGalleries.id })
    .from(videoGalleries)
    .where(
      and(
        eq(videoGalleries.artistId, artistId),
        isNotNull(videoGalleries.publishedAt),
        sql`${videoGalleries.videos} @> ${JSON.stringify([{ source: "youtube", ref: id }])}::jsonb`,
      ),
    )
    .limit(1);
  return !!row;
}
