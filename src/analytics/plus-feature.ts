import type { Db } from "../db/client";
import type { PlusFeature } from "../billing/plus-feature";
import { siteHasPlus } from "../billing/plus-check";

/** Site analytics as a Plus feature: on Standard, visits stop being counted and past counts are kept (CONTEXT.md: Plan). */
export const SITE_ANALYTICS_FEATURE: PlusFeature = {
  name: "Site analytics",
  async whatStops(db: Db, siteId: string) {
    return (await siteHasPlus(db, siteId)) ? ["Visits stop being counted. Past analytics are kept and can still be seen."] : [];
  },
};
