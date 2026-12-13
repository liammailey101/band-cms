import type { PlusFeature } from "../billing/plan";

/** Site analytics as a Plus feature: on Standard, visits stop being counted and past counts are kept (CONTEXT.md: Plan). */
export const SITE_ANALYTICS_FEATURE: PlusFeature = {
  name: "Site analytics",
  async whatStops() {
    return ["Visits stop being counted. Past analytics are kept and can still be seen."];
  },
};
