import { EXAMPLE_ITEM_ID, SAMPLE_PARAGRAPHS, samplePictureId } from "./example-item";
import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { previewsPath } from "./gallery-previews";
import { galleryOrderBy, type GalleryOrder } from "./gallery-order";
import type { Db } from "../db/client";
import { photoGalleries, type GalleryPhoto } from "../db/schema";

/** Photo galleries as Sites show them: published galleries of the Site's own Artist (ADR 0001). */

export type SitePhotoGallery = {
  id: string;
  slug: string;
  title: string;
  date: string;
  /** "" when none. */
  description: string;
  cover: string | null;
  photos: GalleryPhoto[];
};

/** A gallery in a list: without its photos, which a list never shows, but with how many there are and the cover to show. */
export type SiteGallerySummary = {
  id: string;
  slug: string;
  title: string;
  date: string;
  coverMedia: string | null;
  photoCount: number;
  /** Media ids of its 2nd to 4th photos, for a list to show as small previews. */
  previewMedia: string[];
};

type Reader = Pick<Db, "select">;

const columns = {
  id: photoGalleries.id,
  slug: photoGalleries.slug,
  title: photoGalleries.title,
  date: photoGalleries.date,
  description: photoGalleries.description,
  cover: photoGalleries.cover,
  photos: photoGalleries.photos,
};

const live = (artistId: string) => and(eq(photoGalleries.artistId, artistId), isNotNull(photoGalleries.publishedAt));

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const livePhotoGalleriesWhere = live;

/**
 * One page of the Artist's published galleries, newest first or in their
 * hand-set order, with their photo counts, covers (the first photo when none
 * is chosen) and previews; and how many there are. `withPhotos` leaves out
 * galleries with no photos yet.
 */
export async function liveGalleries(db: Reader, artistId: string, query: { limit: number; offset: number; order?: GalleryOrder; withPhotos?: boolean }) {
  const where = query.withPhotos ? and(live(artistId), sql`jsonb_array_length(${photoGalleries.photos}) > 0`) : live(artistId);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: photoGalleries.id,
        slug: photoGalleries.slug,
        title: photoGalleries.title,
        date: photoGalleries.date,
        coverMedia: sql<string | null>`coalesce(${photoGalleries.cover}::text, ${photoGalleries.photos}->0->>'media')`,
        photoCount: sql<number>`jsonb_array_length(${photoGalleries.photos})::int`,
        previewMedia: sql<string[]>`jsonb_path_query_array(${photoGalleries.photos}, ${previewsPath(1, ".media")}::jsonpath)`,
      })
      .from(photoGalleries)
      .where(where)
      .orderBy(...galleryOrderBy("photo-gallery", query.order ?? "newest"))
      .limit(query.limit)
      .offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(photoGalleries).where(where),
  ]);
  return { galleries: rows as SiteGallerySummary[], total };
}

/** The Artist's published gallery with this URL name (at its address) or id (chosen in a Component's settings), if any. */
export async function liveGallery(db: Reader, artistId: string, by: { slug: string } | { id: string }): Promise<SitePhotoGallery | null> {
  const which = "slug" in by ? eq(photoGalleries.slug, by.slug) : eq(photoGalleries.id, by.id);
  const [row] = await db.select(columns).from(photoGalleries).where(and(live(artistId), which));
  return row ?? null;
}

/** A gallery to fill a gallery Detail layout's preview: the newest published one, else an empty example. Never an unpublished gallery. */
export async function sampleGallery(db: Reader, artistId: string, today: string): Promise<SitePhotoGallery> {
  const [row] = await db.select(columns).from(photoGalleries).where(live(artistId)).orderBy(desc(photoGalleries.date), desc(photoGalleries.id)).limit(1);
  return row ?? examplePhotoGallery(today);
}

/** The made-up Photo gallery previews show while the Artist has none live: sample pictures with sample captions. */
export function examplePhotoGallery(today: string): SitePhotoGallery {
  const photos = Array.from({ length: 6 }, (_, i) => ({ media: samplePictureId(i), caption: `Sample caption ${i + 1}: lorem ipsum`, credit: "Sample photographer" }));
  return { id: EXAMPLE_ITEM_ID, slug: "example-gallery", title: "Example Photo gallery", date: today, description: SAMPLE_PARAGRAPHS[0], cover: samplePictureId(0), photos };
}

/** The item as its Draft would show it, for a private preview of that item (#255): the live one with the Draft's changes. Null if the Artist has no such item. */
export async function draftPhotoGallery(db: Reader, artistId: string, id: string): Promise<SitePhotoGallery | null> {
  const [row] = await db.select({ ...columns, draft: photoGalleries.draft }).from(photoGalleries).where(and(eq(photoGalleries.artistId, artistId), eq(photoGalleries.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return { ...live, ...draft } as SitePhotoGallery;
}
