import { and, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import type { PlusFeature } from "../billing/plus-feature";
import { formatSiteDateTime } from "../content/dates";
import type { Db } from "../db/client";
import { componentInstances, pages, sites, socialPosts, socialPostTargets } from "../db/schema";
import { mainSiteOf } from "../sites/main-site";

/**
 * Social posting as a Plus feature (src/billing/plan.ts): it goes with the
 * Artist's Main Site, so moving that Site to Standard cancels the Artist's
 * Social posts still to go. Their record stays in the social log.
 */

/** The Artist whose Main Site this is, or null when it is no Artist's Main Site. */
async function artistWhoseMainSite(db: Pick<Db, "select" | "selectDistinctOn">, siteId: string) {
  const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.id, siteId));
  if (!site) return null;
  const main = await mainSiteOf(db as Db, site.artistId);
  return main?.id === siteId ? site.artistId : null;
}

const stillToGo = (artistId: string) => and(eq(socialPosts.artistId, artistId), isNull(socialPosts.claimedAt));

export const SOCIAL_POSTING: PlusFeature = {
  name: "Social posting",
  async whatStops(db, siteId) {
    const artistId = await artistWhoseMainSite(db, siteId);
    if (!artistId) return [];
    const posts = await db.select({ itemTitle: socialPosts.itemTitle, sendAt: socialPosts.sendAt }).from(socialPosts).where(stillToGo(artistId)).orderBy(socialPosts.sendAt);
    return posts.map((post) => `Scheduled Social post: ${post.itemTitle}, ${formatSiteDateTime(post.sendAt)} (UK time)`);
  },
  async stop(tx, siteId) {
    const artistId = await artistWhoseMainSite(tx as unknown as Db, siteId);
    if (!artistId) return;
    const posts = await tx.update(socialPosts).set({ claimedAt: new Date() }).where(stillToGo(artistId)).returning({ id: socialPosts.id });
    if (posts.length === 0) return;
    await tx
      .update(socialPostTargets)
      .set({ status: "cancelled", failure: "The Artist's Main Site moved to the Standard Plan." })
      .where(and(inArray(socialPostTargets.postId, posts.map((p) => p.id)), eq(socialPostTargets.status, "waiting")));
  },
};

/**
 * The Social feed as a Plus feature: on a Standard Site the Component shows
 * nothing (src/components/social-feed.tsx), so moving to Standard lists the
 * live Pages that show one. Nothing is deleted or changed: the Component
 * shows the feed again if the Site goes back to Plus.
 */
export const SOCIAL_FEED: PlusFeature = {
  name: "Social feed",
  async whatStops(db, siteId) {
    const rows = await db
      .selectDistinct({ title: pages.title, path: pages.path })
      .from(componentInstances)
      .innerJoin(pages, eq(pages.id, componentInstances.pageId))
      .where(and(eq(pages.siteId, siteId), eq(componentInstances.type, "social-feed"), isNotNull(pages.publishedAt)))
      .orderBy(pages.path);
    return rows.map((page) => `Social feed on the Page ${page.title} (${page.path})`);
  },
};
