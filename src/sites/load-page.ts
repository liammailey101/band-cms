import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { componentInstances, pages } from "../db/schema";

export type PlacedComponent = { type: string; props: unknown };
export type PublishedPage = {
  title: string;
  seoTitle?: string | null;
  seoDescription?: string | null;
  components: PlacedComponent[];
};

/** The Site's Page at `path` with its Components in order, or null if there is no published Page there. */
export async function loadPublishedPage(
  db: Db,
  siteId: string,
  path: string,
): Promise<PublishedPage | null> {
  const [page] = await db
    .select()
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.path, path), isNotNull(pages.publishedAt)));
  if (!page) return null;

  const components = await db
    .select({ type: componentInstances.type, props: componentInstances.props })
    .from(componentInstances)
    .where(eq(componentInstances.pageId, page.id))
    .orderBy(asc(componentInstances.position));

  return { title: page.title, seoTitle: page.seoTitle, seoDescription: page.seoDescription, components };
}
