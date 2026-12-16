import { and, eq } from "drizzle-orm";
import { SITE_ANALYTICS_FEATURE } from "../analytics/plus-feature";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, sites } from "../db/schema";
import { log } from "../observability/log";
import { syncBillingAfterChange } from "./billing";
import type { BillingGateway } from "./gateway";
import { audioPlayerFeature } from "./audio-player-feature";
import { isPlan, PRO_STEPS_PER_MONTH, type Plan } from "./pricing";
import { planHasPlus, planHasPro } from "./plus-check";
import { countdownFeature } from "../sites/countdown-feature";
import { homeTakeoverFeature } from "../sites/home-takeover";
import { linkInBioFeature } from "../sites/link-in-bio";
import type { PlusFeature } from "./plus-feature";
import { SOCIAL_FEED, SOCIAL_POSTING } from "../social/plus-feature";

/**
 * A Site's Plan (CONTEXT.md: Plan), and the one place that says whether a
 * Site has Plus. Every Plus feature asks `siteHasPlus` (or `planHasPlus`
 * with a plan it already loaded) and never reads the Plan itself.
 */

// The check itself lives apart, so Components can ask it without loading the Plus features (which load the Page builder).
export { artistHasPlusSite, planHasPlus, planHasPro, siteHasPlus } from "./plus-check";

export type { PlusFeature } from "./plus-feature";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Every Plus feature. Each Plus feature's ticket adds itself here. */
export const PLUS_FEATURES: PlusFeature[] = [SOCIAL_POSTING, SOCIAL_FEED, linkInBioFeature, countdownFeature, homeTakeoverFeature, SITE_ANALYTICS_FEATURE, audioPlayerFeature];

/** Start or stop each Plus feature for a Site that has just moved to `plan`. */
export async function changePlusFeatures(tx: Tx, siteId: string, plan: Plan, features: readonly PlusFeature[] = PLUS_FEATURES) {
  for (const feature of features) {
    if (planHasPlus(plan)) await feature.start?.(tx, siteId);
    else await feature.stop?.(tx, siteId);
  }
}

/** What will stop if the Site moves back to Standard, feature by feature (features it doesn't use left out). */
export async function whatStopsOnStandard(db: Db, siteId: string, features: readonly PlusFeature[] = PLUS_FEATURES) {
  const listed = await Promise.all(features.map(async (feature) => ({ feature: feature.name, stops: await feature.whatStops(db, siteId) })));
  return listed.filter((entry) => entry.stops.length > 0);
}

/** Everything a Site on `plan` loses on Standard, for the screens that ask first: Pro's own extras (#216), then the Plus features it uses. */
export async function stopsOnStandard(db: Db, site: { id: string; plan: Plan }) {
  const features = await whatStopsOnStandard(db, site.id);
  return planHasPro(site.plan) ? [{ feature: "Pro", stops: PRO_EXTRAS }, ...features] : features;
}

/** One of the Workspace's Sites with its Plan, or a refusal that looks like a Site that doesn't exist. */
export async function siteForPlan(db: Pick<Db, "select">, workspaceId: string, siteId: string) {
  const [site] = await db
    .select({ id: sites.id, name: sites.name, plan: sites.plan, freeUntil: sites.freeUntil, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, workspaceId)));
  if (!site) throw new WorkspaceError("site-not-found");
  return site;
}

/**
 * Put one of the Workspace's Sites on a Plan (owners only, by route), then
 * bring Stripe in step. Moving to Standard stops each Plus feature first
 * (Pro has every Plus feature, so moving between Plus and Pro stops none);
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
    await tx.update(sites).set({ plan }).where(eq(sites.id, siteId));
    // Between Plus and Pro the Plus features carry on; Pro's own steps follow the Plan as it is (src/ai/creator-purchase.ts).
    if (planHasPlus(site.plan) !== planHasPlus(plan)) await changePlusFeatures(tx, siteId, plan, features);
  });
  log.info("billing.site_plan", { siteId, plan, previous: site.plan });
  await syncBillingAfterChange(db, workspaceId, gateway);
}

/** What Pro adds over Plus, in words for owners. */
export const PRO_EXTRAS = [`${PRO_STEPS_PER_MONTH} AI site creator steps a month`, "Priority support"];

/** Each Plan's own extras over Standard, cumulative: what a Site gains or loses moving between them. */
const PLAN_EXTRAS: Record<Plan, string[]> = {
  standard: [],
  plus: PLUS_FEATURES.map((feature) => feature.name),
  pro: [...PLUS_FEATURES.map((feature) => feature.name), ...PRO_EXTRAS],
};

/** What a Site gains (`starts`) and loses (`stops`) moving from one Plan to another. */
export function planChange(from: Plan, to: Plan) {
  return { starts: PLAN_EXTRAS[to].filter((extra) => !PLAN_EXTRAS[from].includes(extra)), stops: PLAN_EXTRAS[from].filter((extra) => !PLAN_EXTRAS[to].includes(extra)) };
}
