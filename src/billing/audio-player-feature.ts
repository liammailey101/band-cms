import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { componentInstances, pages } from "../db/schema";
import type { PlusFeature } from "./plan";

/**
 * The Audio player (#185) as a Plus feature: on Standard it is not shown
 * (its Component loads nothing). Moving to Standard hides it and deletes
 * nothing, so the frame keeps it for when the Site is on Plus again.
 */
export const audioPlayerFeature: PlusFeature = {
  name: "Audio player",
  async whatStops(db, siteId) {
    const [placed] = await (db as Pick<Db, "select">)
      .select({ id: componentInstances.id })
      .from(componentInstances)
      .innerJoin(pages, eq(pages.id, componentInstances.pageId))
      .where(and(eq(pages.siteId, siteId), eq(pages.isFrame, true), eq(componentInstances.type, "audio-player")))
      .limit(1);
    return placed ? ["The Audio player in the Site frame is hidden. It stays in the frame, and shows again on Plus."] : [];
  },
};
