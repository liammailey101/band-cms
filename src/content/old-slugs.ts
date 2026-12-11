import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { contentOldSlugs, gigs, newsPosts, photoGalleries, releases, songs, videoGalleries, type ContentType } from "../db/schema";

/**
 * Old addresses (CONTEXT.md): when a live Content item takes a new URL
 * name, its old one is kept, so the item's old addresses on every Site send
 * visitors on to its new ones (src/sites/resolve-path.ts).
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

const TABLES = { news: newsPosts, gig: gigs, release: releases, "photo-gallery": photoGalleries, "video-gallery": videoGalleries, song: songs } as const;

/** On publishing: keep a live item's old URL name if the new one differs, and stop keeping the new one as old. */
export async function rememberOldSlug(
  tx: Tx,
  item: { artistId: string; contentType: ContentType; itemId: string; liveSlug: string | null; newSlug: string },
) {
  const { artistId, contentType, itemId, liveSlug, newSlug } = item;
  await tx
    .delete(contentOldSlugs)
    .where(and(eq(contentOldSlugs.artistId, artistId), eq(contentOldSlugs.contentType, contentType), eq(contentOldSlugs.slug, newSlug)));
  if (!liveSlug || liveSlug === newSlug) return;
  await tx
    .insert(contentOldSlugs)
    .values({ artistId, contentType, slug: liveSlug, itemId })
    .onConflictDoUpdate({ target: [contentOldSlugs.artistId, contentOldSlugs.contentType, contentOldSlugs.slug], set: { itemId, createdAt: new Date() } });
}

/** The URL name now used by the item that once had `slug`, if any (live or not: the caller checks). */
export async function currentSlugOf(db: Pick<Db, "select">, artistId: string, contentType: ContentType, slug: string): Promise<string | null> {
  const table = TABLES[contentType];
  const [row] = await db
    .select({ slug: table.slug })
    .from(contentOldSlugs)
    .innerJoin(table, and(eq(table.id, contentOldSlugs.itemId), eq(table.artistId, contentOldSlugs.artistId)))
    .where(and(eq(contentOldSlugs.artistId, artistId), eq(contentOldSlugs.contentType, contentType), eq(contentOldSlugs.slug, slug)));
  return row?.slug ?? null;
}
