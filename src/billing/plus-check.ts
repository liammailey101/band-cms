import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sites } from "../db/schema";
import type { Plan } from "./pricing";

/** Whether a Plan includes the Plus features (CONTEXT.md: Plan). Components import it from here; everything else through src/billing/plan.ts, which also holds the Plus features. */
export const planHasPlus = (plan: Plan) => plan === "plus";

/** Whether the Site is on the Plus Plan; false for a Site that doesn't exist. */
export async function siteHasPlus(db: Pick<Db, "select">, siteId: string) {
  const [site] = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.id, siteId));
  return site ? planHasPlus(site.plan) : false;
}
