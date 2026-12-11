import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { photoGalleries, videoGalleries, type ContentType } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";

/**
 * The hand-set order of an Artist's Photo galleries or Video galleries
 * (CONTEXT.md: Photo gallery, Video gallery): the order gallery lists show
 * them in when set to "hand-set", rather than newest first. Live as soon as
 * it is saved, like the Line-up, so it takes "edit-live-content". A gallery
 * not yet placed (a new one) comes after those placed, newest first.
 */

export type GalleryKind = Extract<ContentType, "photo-gallery" | "video-gallery">;

/** How a gallery list orders its galleries. */
export const GALLERY_ORDERS = ["newest", "hand-set"] as const;
export type GalleryOrder = (typeof GALLERY_ORDERS)[number];

const TABLES = { "photo-gallery": photoGalleries, "video-gallery": videoGalleries } as const;

/** Sort columns for one kind of gallery: hand-set (placed first, then the rest newest first) or newest first. */
export function galleryOrderBy(kind: GalleryKind, order: GalleryOrder) {
  const table = TABLES[kind];
  const newest = [desc(table.date), desc(table.id)];
  return order === "hand-set" ? [sql`${table.listPosition} asc nulls last`, ...newest] : newest;
}

/** The Artist's galleries of this kind in their hand-set order, for the ordering screen; published or not. */
export async function galleriesInOrder(db: Db, actor: Actor, artistId: string, kind: GalleryKind) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const table = TABLES[kind];
  return db
    .select({
      id: table.id,
      title: sql<string>`coalesce(${table.draft}->>'title', ${table.title})`,
      date: sql<string>`${table.date}::text`,
      published: sql<boolean>`${table.publishedAt} is not null`,
    })
    .from(table)
    .where(eq(table.artistId, artistId))
    // No limit: saving the order names every gallery, so the screen must show every one.
    .orderBy(...galleryOrderBy(kind, "hand-set"));
}

/**
 * Put the Artist's galleries of this kind in this order: `ids` names every
 * one of them once. Refused when it doesn't, such as when a gallery was
 * added or deleted while the order was being set.
 */
export async function setGalleryOrder(db: Db, actor: Actor, artistId: string, kind: GalleryKind, ids: string[]) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const table = TABLES[kind];
  await db.transaction(async (tx) => {
    const rows = await tx.select({ id: table.id }).from(table).where(eq(table.artistId, artistId)).for("update");
    const known = new Set(rows.map((r) => r.id));
    const wanted = ids.map((id) => id.trim().toLowerCase());
    if (wanted.length !== known.size || new Set(wanted).size !== wanted.length || !wanted.every((id) => known.has(id))) {
      throw new WorkspaceError("gallery-order-invalid");
    }
    for (const [i, id] of wanted.entries()) {
      await tx.update(table).set({ listPosition: i + 1 }).where(and(eq(table.id, id), eq(table.artistId, artistId)));
    }
  });
  log.info("gallery_order.saved", { artistId, contentType: kind, count: ids.length });
}

