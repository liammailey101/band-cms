import { EXAMPLE_ITEM_ID, SAMPLE_PARAGRAPHS, samplePictureId, sampleGalleryVideos } from "./example-item";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { previewsPath } from "./gallery-previews";
import { galleryOrderBy, type GalleryOrder } from "./gallery-order";
import type { Db } from "../db/client";
import { videoGalleries, type GalleryVideo } from "../db/schema";

/** Video galleries as Sites show them: published galleries of the Site's own Artist (ADR 0001). */

export type SiteVideoGallery = {
  id: string;
  slug: string;
  title: string;
  date: string;
  description: string;
  cover: string | null;
  videos: GalleryVideo[];
};

/** A gallery in a list: without all its videos, which a list never shows, but with how many there are and its first four (for a cover and previews). */
export type SiteVideoGallerySummary = Omit<SiteVideoGallery, "videos"> & { videoCount: number; firstVideos: GalleryVideo[] };

type Reader = Pick<Db, "select">;

const columns = {
  id: videoGalleries.id,
  slug: videoGalleries.slug,
  title: videoGalleries.title,
  date: videoGalleries.date,
  description: videoGalleries.description,
  cover: videoGalleries.cover,
  videos: videoGalleries.videos,
};

const live = (artistId: string) => and(eq(videoGalleries.artistId, artistId), isNotNull(videoGalleries.publishedAt));

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const liveVideoGalleriesWhere = live;

/** One page of the Artist's published Video galleries, newest first or in their hand-set order, with their video counts and first videos; and how many there are. `withVideos` leaves out galleries with no videos yet. */
export async function liveVideoGalleries(db: Reader, artistId: string, query: { limit: number; offset: number; order?: GalleryOrder; withVideos?: boolean }) {
  const where = query.withVideos ? and(live(artistId), sql`jsonb_array_length(${videoGalleries.videos}) > 0`) : live(artistId);
  const { videos: _videos, ...summary } = columns;
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        ...summary,
        videoCount: sql<number>`jsonb_array_length(${videoGalleries.videos})::int`,
        firstVideos: sql<GalleryVideo[]>`jsonb_path_query_array(${videoGalleries.videos}, ${previewsPath(0)}::jsonpath)`,
      })
      .from(videoGalleries)
      .where(where)
      .orderBy(...galleryOrderBy("video-gallery", query.order ?? "newest"))
      .limit(query.limit)
      .offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(videoGalleries).where(where),
  ]);
  return { galleries: rows as SiteVideoGallerySummary[], total };
}

/** The Artist's published Video gallery with this URL name (at its address) or id (chosen in a Component's settings), if any. */
export async function liveVideoGallery(db: Reader, artistId: string, by: { slug: string } | { id: string }): Promise<SiteVideoGallery | null> {
  const which = "slug" in by ? eq(videoGalleries.slug, by.slug) : eq(videoGalleries.id, by.id);
  const [row] = await db.select(columns).from(videoGalleries).where(and(live(artistId), which));
  return row ?? null;
}

/** A gallery to fill a Video gallery layout's preview: the newest published one, else an empty example. Never an unpublished gallery. */
export async function sampleVideoGallery(db: Reader, artistId: string, today: string): Promise<SiteVideoGallery> {
  const [row] = await db.select(columns).from(videoGalleries).where(live(artistId)).orderBy(desc(videoGalleries.date), desc(videoGalleries.id)).limit(1);
  return row ?? exampleVideoGallery(today);
}

/** The made-up Video gallery previews show while the Artist has none live: sample videos drawn as grey stills. */
export function exampleVideoGallery(today: string): SiteVideoGallery {
  return { id: EXAMPLE_ITEM_ID, slug: "example-videos", title: "Example Video gallery", date: today, description: SAMPLE_PARAGRAPHS[0], cover: samplePictureId(0), videos: sampleGalleryVideos(3) };
}

/** The item as its Draft would show it, for a private preview of that item (#255): the live one with the Draft's changes. Null if the Artist has no such item. */
export async function draftVideoGallery(db: Reader, artistId: string, id: string): Promise<SiteVideoGallery | null> {
  const [row] = await db.select({ ...columns, draft: videoGalleries.draft }).from(videoGalleries).where(and(eq(videoGalleries.artistId, artistId), eq(videoGalleries.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return { ...live, ...draft } as SiteVideoGallery;
}
