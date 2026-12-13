import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import type { Db } from "../db/client";
import { artists, sites } from "../db/schema";
import { log } from "../observability/log";
import { siteForDesign } from "../page-builder/page-builder";

/**
 * Each Artist's Main Site (CONTEXT.md: Main Site): the Site its Designers
 * chose, or, until they choose one or once the chosen Site is deleted, the
 * Artist's oldest Site. So an Artist's first Site is its Main Site, and an
 * Artist with no Sites has none. Keyed by Artist id; Artists with no Sites
 * are left out.
 */
export async function mainSiteIds(db: Pick<Db, "selectDistinctOn">, artistIds: readonly string[]): Promise<Map<string, string>> {
  if (artistIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([sites.artistId], {
      artistId: sites.artistId,
      siteId: sites.id,
    })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(inArray(sites.artistId, [...artistIds]))
    // The chosen Site first; failing that, the oldest.
    .orderBy(asc(sites.artistId), sql`${sites.id} = ${artists.mainSiteId} desc nulls last`, asc(sites.createdAt), asc(sites.id));
  return new Map(rows.map((row) => [row.artistId, row.siteId]));
}

/** One Artist's Main Site, or null if the Artist has no Sites. */
export async function mainSiteOf(db: Pick<Db, "select" | "selectDistinctOn">, artistId: string) {
  const siteId = (await mainSiteIds(db, [artistId])).get(artistId);
  if (!siteId) return null;
  const [site] = await db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistId: sites.artistId })
    .from(sites)
    .where(eq(sites.id, siteId));
  return site ?? null;
}

/** Make a Site its Artist's Main Site. Owners and the Artist's Designers only (they may design its Sites). */
export async function setMainSite(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  await db.update(artists).set({ mainSiteId: site.id }).where(and(eq(artists.id, site.artistId), eq(artists.workspaceId, actor.workspaceId)));
  log.info("artist.main_site_set", { workspaceId: actor.workspaceId, artistId: site.artistId, siteId: site.id, staffId: actor.id });
}
