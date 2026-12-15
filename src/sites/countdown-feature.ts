import { and, asc, eq, isNotNull } from "drizzle-orm";
import type { PlusFeature } from "../billing/plus-feature";
import { componentInstances, pages } from "../db/schema";

/**
 * The Countdown Component as a Plus feature: on Standard, Countdowns stop showing, though they stay
 * on their Pages, ready if the Site goes back on Plus. The owner sees which Pages have one first.
 */
export const countdownFeature: PlusFeature = {
  name: "Countdown",
  async whatStops(db, siteId) {
    const found = await db
      .selectDistinct({ title: pages.title, path: pages.path })
      .from(componentInstances)
      .innerJoin(pages, eq(componentInstances.pageId, pages.id))
      .where(and(eq(pages.siteId, siteId), eq(componentInstances.type, "countdown"), isNotNull(pages.publishedAt)))
      .orderBy(asc(pages.path));
    return found.map((page) => `The Countdown on ${page.title} (${page.path})`);
  },
};
