import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sites } from "../db/schema";
import type { Plan } from "./pricing";

/** Whether a Plan includes the Plus features (CONTEXT.md: Plan). Components, and code that src/billing/plan.ts itself imports (the Plus features, Site analytics counting), import it from here to avoid an import cycle; everything else through src/billing/plan.ts, which also holds the Plus features. */
export const planHasPlus = (plan: Plan) => plan === "plus" || plan === "pro";

/** Whether a Plan includes Pro's monthly AI steps and priority support: Pro only (#216). */
export const planHasPro = (plan: Plan) => plan === "pro";

/** Whether the Site has the Plus features (on Plus or Pro); false for a Site that doesn't exist. */
export async function siteHasPlus(db: Pick<Db, "select">, siteId: string) {
  const [site] = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.id, siteId));
  return site ? planHasPlus(site.plan) : false;
}

/** Whether any of the Artist's Sites has the Plus features (Plus or Pro), for a Plus feature that works per Artist (the Social feed copy). */
export async function artistHasPlusSite(db: Pick<Db, "select">, artistId: string) {
  const rows = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.artistId, artistId));
  return rows.some((site) => planHasPlus(site.plan));
}

/** Whether the Site is on the Pro Plan; false for a Site that doesn't exist. */
export async function siteHasPro(db: Pick<Db, "select">, siteId: string) {
  const [site] = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.id, siteId));
  return site ? planHasPro(site.plan) : false;
}
