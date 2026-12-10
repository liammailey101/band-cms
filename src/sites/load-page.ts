import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { componentInstances, pages, type ContentType } from "../db/schema";

export type PlacedComponent = { type: string; props: unknown };
export type PublishedPage = {
  title: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  components: PlacedComponent[];
};

/**
 * The Site's Page at `path` with its Components in order, or null if there is
 * no published Page there. Detail layouts are never served at their own
 * path: only through an item's address (see `loadDetailLayouts`).
 */
export async function loadPublishedPage(db: Db, siteId: string, path: string): Promise<PublishedPage | null> {
  const [page] = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.path, path), isNotNull(pages.publishedAt), isNull(pages.detailOf)));
  if (!page) return null;
  return { title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, components: await loadComponents(db, page.id) };
}

/** The Site's published Detail layouts: which Content type each shows and its URL pattern. */
export async function loadDetailLayouts(db: Db, siteId: string) {
  const rows = await db
    .select({ id: pages.id, pattern: pages.path, detailOf: pages.detailOf, title: pages.title })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), isNotNull(pages.detailOf), isNotNull(pages.publishedAt)));
  return rows as { id: string; pattern: string; detailOf: ContentType; title: string }[];
}

/** A published Page's Components, in order. */
export async function loadComponents(db: Db, pageId: string): Promise<PlacedComponent[]> {
  return db
    .select({ type: componentInstances.type, props: componentInstances.props })
    .from(componentInstances)
    .where(eq(componentInstances.pageId, pageId))
    .orderBy(asc(componentInstances.position));
}
