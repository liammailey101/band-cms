import { and, eq } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, sites } from "../db/schema";
import { log } from "../observability/log";
import { syncBillingAfterChange } from "./billing";
import type { BillingGateway } from "./gateway";
import { isPlan, type Plan } from "./pricing";
import { SOCIAL_FEED, SOCIAL_POSTING } from "../social/plus-feature";

/**
 * A Site's Plan (CONTEXT.md: Plan), and the one place that says whether a
 * Site has Plus. Every Plus feature asks `siteHasPlus` (or `planHasPlus`
 * with a plan it already loaded) and never reads the Plan itself.
 */

export const planHasPlus = (plan: Plan) => plan === "plus";

/** Whether any of the Artist's Sites is on the Plus Plan, for a Plus feature that works per Artist (the Social feed copy). */
export async function artistHasPlusSite(db: Pick<Db, "select">, artistId: string) {
  const rows = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.artistId, artistId));
  return rows.some((site) => planHasPlus(site.plan));
}

/** Whether the Site is on the Plus Plan; false for a Site that doesn't exist. */
export async function siteHasPlus(db: Pick<Db, "select">, siteId: string) {
  const [site] = await db.select({ plan: sites.plan }).from(sites).where(eq(sites.id, siteId));
  return site ? planHasPlus(site.plan) : false;
}

/**
 * A Plus feature, for moving a Site back to Standard: `whatStops` says, in
 * words for the owner, what of it the Site uses that will stop (nothing when
 * it uses none), and `stop` does whatever must happen then, such as
 * cancelling something booked. Nothing is deleted (CONTEXT.md: Plan).
 */
export type PlusFeature = {
  name: string;
  whatStops(db: Db, siteId: string): Promise<string[]>;
  /** Run in the transaction that moves the Site to Standard. */
  stop?(tx: Tx, siteId: string): Promise<void>;
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Every Plus feature. Each Plus feature's ticket adds itself here. */
export const PLUS_FEATURES: PlusFeature[] = [SOCIAL_POSTING, SOCIAL_FEED];

/** What will stop if the Site moves back to Standard, feature by feature (features it doesn't use left out). */
export async function whatStopsOnStandard(db: Db, siteId: string, features: readonly PlusFeature[] = PLUS_FEATURES) {
  const listed = await Promise.all(features.map(async (feature) => ({ feature: feature.name, stops: await feature.whatStops(db, siteId) })));
  return listed.filter((entry) => entry.stops.length > 0);
}

/** One of the Workspace's Sites with its Plan, or a refusal that looks like a Site that doesn't exist. */
export async function siteForPlan(db: Pick<Db, "select">, workspaceId: string, siteId: string) {
  const [site] = await db
    .select({ id: sites.id, name: sites.name, plan: sites.plan, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, workspaceId)));
  if (!site) throw new WorkspaceError("site-not-found");
  return site;
}

/**
 * Put one of the Workspace's Sites on a Plan (owners only, by route), then
 * bring Stripe in step. Moving to Standard stops each Plus feature first;
 * the screen shows `whatStopsOnStandard` before the owner confirms.
 */
export async function setSitePlan(
  db: Db,
  workspaceId: string,
  siteId: string,
  plan: string,
  gateway: BillingGateway | null,
  features: readonly PlusFeature[] = PLUS_FEATURES,
) {
  if (!isPlan(plan)) throw new WorkspaceError("plan-invalid", "plan");
  const site = await siteForPlan(db, workspaceId, siteId);
  if (site.plan === plan) return;
  await db.transaction(async (tx) => {
    if (!planHasPlus(plan)) for (const feature of features) await feature.stop?.(tx, siteId);
    await tx.update(sites).set({ plan }).where(eq(sites.id, siteId));
  });
  log.info("billing.site_plan", { siteId, plan, previous: site.plan });
  await syncBillingAfterChange(db, workspaceId, gateway);
}
