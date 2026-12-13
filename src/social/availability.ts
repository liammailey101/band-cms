import type { Db } from "../db/client";
import { planHasPlus } from "../billing/plus-check";
import { mainSiteOf } from "../sites/main-site";

/** Whether the Artist can use social posting: only when its Main Site is on the Plus Plan (CONTEXT.md: Social post). */
export async function socialPostingAvailable(db: Pick<Db, "selectDistinctOn">, artistId: string) {
  const site = await mainSiteOf(db, artistId);
  return site ? planHasPlus(site.plan) : false;
}
