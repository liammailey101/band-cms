import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { photoGalleries, type GalleryPhoto } from "../db/schema";

/** Photo galleries as Sites show them: published galleries of the Site's own Artist (ADR 0001). */

export type SitePhotoGallery = {
  id: string;
  slug: string;
  title: string;
  date: string;
  cover: string | null;
  photos: GalleryPhoto[];
};

/** A gallery in a list: without its photos, which a list never shows, but with how many there are and the cover to show. */
export type SiteGallerySummary = { id: string; slug: string; title: string; date: string; coverMedia: string | null; photoCount: number };

type Reader = Pick<Db, "select">;

const columns = {
  id: photoGalleries.id,
  slug: photoGalleries.slug,
  title: photoGalleries.title,
  date: photoGalleries.date,
  cover: photoGalleries.cover,
  photos: photoGalleries.photos,
};

const live = (artistId: string) => and(eq(photoGalleries.artistId, artistId), isNotNull(photoGalleries.publishedAt));

/** One page of the Artist's published galleries, newest first, with their photo counts and covers (the first photo when none is chosen); and how many there are. */
export async function liveGalleries(db: Reader, artistId: string, query: { limit: number; offset: number }) {
  const where = live(artistId);
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: photoGalleries.id,
        slug: photoGalleries.slug,
        title: photoGalleries.title,
        date: photoGalleries.date,
        coverMedia: sql<string | null>`coalesce(${photoGalleries.cover}::text, ${photoGalleries.photos}->0->>'media')`,
        photoCount: sql<number>`jsonb_array_length(${photoGalleries.photos})::int`,
      })
      .from(photoGalleries)
      .where(where)
      .orderBy(desc(photoGalleries.date), desc(photoGalleries.id))
      .limit(query.limit)
      .offset(query.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(photoGalleries).where(where),
  ]);
  return { galleries: rows as SiteGallerySummary[], total };
}

/** The Artist's published gallery with this URL name, if any. */
export async function liveGallery(db: Reader, artistId: string, slug: string): Promise<SitePhotoGallery | null> {
  const [row] = await db.select(columns).from(photoGalleries).where(and(live(artistId), eq(photoGalleries.slug, slug)));
  return row ?? null;
}

/** The Artist's published gallery with this id, if any: for a gallery chosen in a Component's settings. */
export async function liveGalleryById(db: Reader, artistId: string, id: string): Promise<SitePhotoGallery | null> {
  const [row] = await db.select(columns).from(photoGalleries).where(and(live(artistId), eq(photoGalleries.id, id)));
  return row ?? null;
}

/** A gallery to fill a gallery Detail layout's preview: the newest published one, else an empty example. Never an unpublished gallery. */
export async function sampleGallery(db: Reader, artistId: string, today: string): Promise<SitePhotoGallery> {
  const [row] = await db.select(columns).from(photoGalleries).where(live(artistId)).orderBy(desc(photoGalleries.date), desc(photoGalleries.id)).limit(1);
  return row ?? { id: "00000000-0000-0000-0000-000000000000", slug: "example-gallery", title: "Example Photo gallery", date: today, cover: null, photos: [] };
}
