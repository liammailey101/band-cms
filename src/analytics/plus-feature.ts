import type { Db } from "../db/client";
import type { PlusFeature } from "../billing/plan";

/** Site analytics as a Plus feature: on Standard, visits stop being counted and past counts are kept (CONTEXT.md: Plan). */
export const SITE_ANALYTICS_FEATURE: PlusFeature = {
  name: "Site analytics",
  async whatStops(db: Db, siteId: string) {
    // Loaded here, not imported above: src/billing/plan.ts lists this feature, so a static import would be circular.
    const { siteHasPlus } = await import("../billing/plan");
    return (await siteHasPlus(db, siteId)) ? ["Visits stop being counted. Past analytics are kept and can still be seen."] : [];
  },
};
