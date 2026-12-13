import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sites } from "../db/schema";
import type { Plan } from "./pricing";

/** Whether a Plan includes the Plus features (CONTEXT.md: Plan). Components, and code that src/billing/plan.ts itself imports (the Plus features, Site analytics counting), import it from here to avoid an import cycle; everything else through src/billing/plan.ts, which also holds the Plus features. */
export const planHasPlus = (plan: Plan) => plan === "plus";

/** Whether the Site is on the Plus Plan; false for a Site that doesn't exist. */
export async function siteHasPlus(db: Pick<Db, "select">, siteId: string) {
  const [site] = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.id, siteId));
  return site ? planHasPlus(site.plan) : false;
}
