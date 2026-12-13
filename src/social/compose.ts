import { and, eq, isNotNull, lte } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import type { Db } from "../db/client";
import { gigs, newsPosts, photoGalleries, releases, videoGalleries, type ContentType } from "../db/schema";
import { formatSiteDate } from "../content/dates";
import type { AddressableItem } from "../sites/item-address";

/**
 * A live Content item as a Social post starts from (CONTEXT.md: Social
 * post): its title, a line or two about it, its image, and what its address
 * on a Site is made from. Only these types can be posted; Songs can't.
 */

export const POSTABLE_TYPES = ["news", "gig", "release", "photo-gallery", "video-gallery"] as const satisfies readonly ContentType[];
export type PostableType = (typeof POSTABLE_TYPES)[number];
export const isPostableType = (value: string): value is PostableType => (POSTABLE_TYPES as readonly string[]).includes(value);

export type PostableItem = {
  contentType: PostableType;
  id: string;
  title: string;
  /** A line or two for the post's text; may be "". */
  about: string;
  imageId: string | null;
  /** An uploaded video to post where a network takes video (TikTok): a Video gallery's first upload; null for none. */
  videoId: string | null;
  /** When it went (or goes) live. */
  liveFrom: Date;
  /** What the item's address on a Site is made from (src/sites/item-address.ts). */
  address: AddressableItem;
};

/** The item as it is live now, or null when it isn't (a Draft, scheduled, another Artist's). */
export async function postableItem(db: Pick<Db, "select">, artistId: string, contentType: PostableType, itemId: string, now = new Date()): Promise<PostableItem | null> {
  if (!isUuid(itemId)) return null;
  type Postable = typeof newsPosts | typeof gigs | typeof releases | typeof photoGalleries | typeof videoGalleries;
  const live = (table: Postable) => and(eq(table.artistId, artistId), eq(table.id, itemId), isNotNull(table.publishedAt), lte(table.publishedAt, now));
  switch (contentType) {
    case "news": {
      const [row] = await db.select().from(newsPosts).where(live(newsPosts));
      return row && { contentType, id: row.id, title: row.title, about: row.summary, imageId: row.coverImage, videoId: null, liveFrom: row.publishedAt!, address: { contentType, slug: row.slug, date: row.publishedAt ?? undefined, tags: row.tags } };
    }
    case "gig": {
      const [row] = await db.select().from(gigs).where(live(gigs));
      if (!row) return null;
      const where = [row.venue, row.city].filter(Boolean).join(", ");
      const about = `${formatSiteDate(new Date(`${row.date}T12:00:00Z`))}, ${where}.${row.ticketUrl && row.status === "on-sale" ? " Tickets on sale now." : ""}`;
      return { contentType, id: row.id, title: `Live: ${where}`, about, imageId: null, videoId: null, liveFrom: row.publishedAt!, address: { contentType, slug: row.slug, date: row.date ?? undefined } };
    }
    case "release": {
      const [row] = await db.select().from(releases).where(live(releases));
      return row && { contentType, id: row.id, title: row.title, about: row.label ? `Out on ${row.label}.` : "", imageId: row.artwork, videoId: null, liveFrom: row.publishedAt!, address: { contentType, slug: row.slug, date: row.releaseDate ?? undefined } };
    }
    case "photo-gallery": {
      const [row] = await db.select().from(photoGalleries).where(live(photoGalleries));
      return row && { contentType, id: row.id, title: row.title, about: row.description, imageId: row.cover ?? row.photos[0]?.media ?? null, videoId: null, liveFrom: row.publishedAt!, address: { contentType, slug: row.slug, date: row.date ?? undefined } };
    }
    case "video-gallery": {
      const [row] = await db.select().from(videoGalleries).where(live(videoGalleries));
      return row && { contentType, id: row.id, title: row.title, about: row.description, imageId: row.cover, videoId: row.videos.find((video) => video.source === "upload")?.ref ?? null, liveFrom: row.publishedAt!, address: { contentType, slug: row.slug, date: row.date ?? undefined } };
    }
  }
}
