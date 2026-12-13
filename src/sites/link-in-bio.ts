import { and, eq, or, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { pages, type PageDraft } from "../db/schema";
import { log } from "../observability/log";
import { insertLiveComponents } from "../page-builder/page-builder";
import { componentsOf } from "../templates/base-templates";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Where every Plus Site's Link-in-bio page lives (CONTEXT.md: Link-in-bio page). */
export const LINK_IN_BIO_PATH = "/links";

/**
 * Give a Site its Link-in-bio page, live and without the Site frame, unless any Page of the Site
 * already uses /links, live or in its Draft (so one a Designer changed, renamed away from or made
 * themselves is never overwritten or added twice). Run when a Site is put on Plus. Returns the new
 * Page's id, or null when it already had one there.
 */
export async function ensureLinkInBioPage(tx: Tx, site: { id: string; artistId: string }): Promise<string | null> {
  // The same lock that keeps two Pages from taking one address (src/page-builder/page-builder.ts).
  await tx.execute(sql`select id from sites where id = ${site.id} for update`);
  const [taken] = await tx
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, site.id), or(eq(pages.path, LINK_IN_BIO_PATH), sql`${pages.draft}->>'path' = ${LINK_IN_BIO_PATH}`)))
    .limit(1);
  if (taken) return null;
  const draft: PageDraft = {
    path: LINK_IN_BIO_PATH,
    title: "Links",
    seoTitle: null,
    seoDescription: null,
    hideFrame: true,
    components: componentsOf([{ type: "link-list", props: { headingLevel: "h1" } }]),
  };
  const [created] = await tx
    .insert(pages)
    .values({ siteId: site.id, path: LINK_IN_BIO_PATH, title: draft.title, hideFrame: true, publishedAt: new Date() })
    .returning({ id: pages.id });
  await insertLiveComponents(tx, created.id, draft);
  log.info("page.link_in_bio.created", { artistId: site.artistId, siteId: site.id, pageId: created.id });
  return created.id;
}
