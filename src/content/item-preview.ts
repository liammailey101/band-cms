import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { isUuid } from "../admin/uuid";
import type { Db } from "../db/client";
import { artists, gigs, newsPosts, pages, photoGalleries, previewLinks, releases, sites, songs, videoGalleries, type ContentType } from "../db/schema";
import { log } from "../observability/log";
import { PREVIEW_LINK_LIFETIME_MS } from "../page-builder/page-builder";
import { hashToken, newToken } from "../security/tokens";
import { itemAddressOnSite } from "../sites/item-address";

/**
 * A Content item's own Preview and View on Site, from its editing screen (#255). The preview is a private
 * link to one of the Artist's Sites showing the item's Draft in its Detail layout, made like a Page's
 * preview link (`preview_links`, with `item_id`), so it follows the Draft and stops after a week.
 */

/** Each Content type's table, and what its address needs: its live date (if dated) and tags. */
const TABLES = {
  news: { table: newsPosts, date: newsPosts.publishedAt, tags: newsPosts.tags },
  gig: { table: gigs, date: gigs.date, tags: null },
  release: { table: releases, date: releases.releaseDate, tags: null },
  "photo-gallery": { table: photoGalleries, date: photoGalleries.date, tags: null },
  "video-gallery": { table: videoGalleries, date: videoGalleries.date, tags: null },
  song: { table: songs, date: null, tags: null },
} as const;

/** The Artist's Sites, its Main Site first, then by name. */
async function sitesOfArtist(db: Db, artistId: string) {
  return db
    .select({ id: sites.id, subdomain: sites.subdomain })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(eq(sites.artistId, artistId))
    .orderBy(desc(sql`${sites.id} = ${artists.mainSiteId}`), asc(sites.name));
}

/**
 * Make a private preview link showing the item's Draft on the first of the Artist's Sites (Main Site
 * first) with a Detail layout for its kind, and return the Site and token. Refused when no Site has one.
 */
export async function createItemPreviewLink(db: Db, actor: Actor, artistId: string, contentType: ContentType, itemId: string, options: { now?: Date } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  if (!isUuid(itemId)) throw new WorkspaceError("item-not-found");
  const { table } = TABLES[contentType];
  const [item] = await db.select({ id: table.id }).from(table).where(and(eq(table.artistId, artistId), eq(table.id, itemId)));
  if (!item) throw new WorkspaceError("item-not-found");
  for (const site of await sitesOfArtist(db, artistId)) {
    // The kind's main layout (not one for a tag), published or not: the preview shows the layout's Draft too.
    const [layout] = await db
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.siteId, site.id), eq(pages.detailOf, contentType), isNull(pages.detailTag)));
    if (!layout) continue;
    const now = options.now ?? new Date();
    const token = newToken();
    await db.insert(previewLinks).values({ pageId: layout.id, itemId, tokenHash: hashToken(token), createdBy: actor.id, expiresAt: new Date(now.getTime() + PREVIEW_LINK_LIFETIME_MS) });
    log.info("content.preview_link_created", { artistId, siteId: site.id, contentType, itemId });
    return { site, token };
  }
  throw new WorkspaceError("preview-no-layout");
}

/**
 * Where the item is live: its address on the first of the Artist's Sites (Main Site first) with a live
 * Detail layout for it; null while it isn't live or no Site shows it. `origin` as for itemAddressOnSite.
 */
export async function liveItemAddress(db: Db, artistId: string, contentType: ContentType, itemId: string, origin: string, now = new Date()): Promise<string | null> {
  const { table, date, tags } = TABLES[contentType];
  const [item] = await db
    .select({ slug: table.slug, publishedAt: table.publishedAt, date: date ?? sql<null>`null`, tags: tags ?? sql<string[]>`'{}'::text[]` })
    .from(table)
    .where(and(eq(table.artistId, artistId), eq(table.id, itemId)));
  // A News post scheduled for later isn't live yet.
  if (!item?.publishedAt || item.publishedAt > now) return null;
  for (const site of await sitesOfArtist(db, artistId)) {
    const address = await itemAddressOnSite(db, site, { contentType, slug: item.slug, date: item.date ?? undefined, tags: item.tags }, origin);
    if (address) return address;
  }
  return null;
}
