import { and, asc, eq, isNotNull, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { componentInstances, pages, type ContentType } from "../db/schema";

/**
 * One Component of a Page, in Page order. One inside a layout Component
 * names that Component's place in the list as `parent`, and which of its
 * slots it sits in; the rest have no parent.
 */
export type PlacedComponent = {
  type: string;
  props: unknown;
  parent?: number | null;
  slot?: number;
  /** The live Component's own id, kept from one publish to the next. A Page builder preview's Components have none; the AI creator's refining preview keeps the Draft ids. */
  id?: string;
};
export type PublishedPage = {
  title: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  /** Search engines are asked not to list it. */
  hideFromSearch?: boolean;
  /** Shown without the Site frame (src/sites/site-frame.ts). */
  hideFrame?: boolean;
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
    .where(
      and(eq(pages.siteId, siteId), eq(pages.path, path), isNotNull(pages.publishedAt), isNull(pages.detailOf), eq(pages.isFrame, false)),
    );
  if (!page) return null;
  return { title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, hideFromSearch: page.hideFromSearch, hideFrame: page.hideFrame, components: await loadComponents(db, page.id) };
}

/** The Site's published Detail layouts: which Content type (and tag) each shows and its URL pattern; tagged ones first, by tag. */
export async function loadDetailLayouts(db: Db, siteId: string) {
  const rows = await db
    .select({ id: pages.id, pattern: pages.path, detailOf: pages.detailOf, detailTag: pages.detailTag, title: pages.title })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), isNotNull(pages.detailOf), isNotNull(pages.publishedAt)))
    .orderBy(asc(pages.detailTag));
  return rows as { id: string; pattern: string; detailOf: ContentType; detailTag: string | null; title: string }[];
}

/** The Site's published Site frame (CONTEXT.md: Site frame), or null if it has none live. */
export async function loadPublishedFrame(db: Db, siteId: string): Promise<PublishedPage | null> {
  const [frame] = await db
    .select({ id: pages.id, title: pages.title })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.isFrame, true), isNotNull(pages.publishedAt)));
  return frame ? { title: frame.title, components: await loadComponents(db, frame.id) } : null;
}

/** A published Page's Components, in order. */
export async function loadComponents(db: Db, pageId: string): Promise<PlacedComponent[]> {
  return db
    .select({ id: componentInstances.id, type: componentInstances.type, props: componentInstances.props, parent: componentInstances.parentPosition, slot: componentInstances.slot })
    .from(componentInstances)
    .where(eq(componentInstances.pageId, pageId))
    .orderBy(asc(componentInstances.position));
}
