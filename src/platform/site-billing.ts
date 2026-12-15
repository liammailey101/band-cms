import { and, eq } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import { syncBillingAfterChange } from "../billing/billing";
import type { BillingGateway } from "../billing/gateway";
import { changePlusFeatures, PLUS_FEATURES, planHasPlus, whatStopsOnStandard, type PlusFeature } from "../billing/plan";
import { isPlan, PLAN_NAMES, type Plan } from "../billing/pricing";
import { formatSiteDate, parseSiteDateTime } from "../content/dates";
import type { Db } from "../db/client";
import { artists, sites, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";
import { recordPlatformChange } from "./platform-log";
import { requirePlatformOwner } from "./platform-staff";
import type { SignedInPlatformStaff } from "./sign-in";

/**
 * A Platform owner makes a Site free until a date (or billed again) and puts
 * it on a Plan (#271), as the pilot's free Sites on Pro. Always with a
 * reason, which the Workspace's owners see with the change.
 */

/** A Site of a Workspace as the Platform admin's Site billing screen shows it. Null when there is no such Site in that Workspace. */
export async function siteForPlatform(db: Db, workspaceId: string, siteId: string, now = new Date()) {
  if (!isUuid(workspaceId) || !isUuid(siteId)) return null;
  const [site] = await db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, plan: sites.plan, freeUntil: sites.freeUntil, artistName: artists.name, workspaceId: workspaces.id, workspaceName: workspaces.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(and(eq(sites.id, siteId), eq(workspaces.id, workspaceId)));
  if (!site) return null;
  return { ...site, freeUntil: site.freeUntil && site.freeUntil > now ? site.freeUntil : null };
}

export type SiteBillingChange = {
  workspaceId: string;
  siteId: string;
  plan: string;
  /** "YYYY-MM-DD" (UK midnight) for free until then; "" for billed as usual. */
  freeUntil: string;
  reason: string;
  /** Moving to Standard stops Plus features: the Platform owner has seen what stops and confirmed. */
  confirmedStandard: boolean;
};

/** What moving to Standard would stop, when the change asks for that and it hasn't been confirmed yet; refuses otherwise. */
export class StandardNeedsConfirming extends PlatformError {
  constructor(readonly stops: Awaited<ReturnType<typeof whatStopsOnStandard>>) {
    super("standard-needs-confirming");
  }
}

function freeUntilFrom(typed: string, now: Date) {
  if (!typed.trim()) return null;
  const until = /^\d{4}-\d{2}-\d{2}$/.test(typed.trim()) ? parseSiteDateTime(`${typed.trim()}T00:00`) : null;
  if (!until) throw new PlatformError("date-invalid", "freeUntil");
  if (until <= now) throw new PlatformError("date-not-future", "freeUntil");
  return until;
}

/** In plain words for the Workspace's owners, such as "Band CMS made Undertones free until 10 December 2027 and put it on Pro". */
function describe(site: { name: string }, before: { plan: Plan; freeUntil: Date | null }, after: { plan: Plan; freeUntil: Date | null }) {
  const parts: string[] = [];
  const freeChanged = (before.freeUntil?.getTime() ?? null) !== (after.freeUntil?.getTime() ?? null);
  if (freeChanged) parts.push(after.freeUntil ? `made ${site.name} free until ${formatSiteDate(after.freeUntil)}` : `made ${site.name} billed as usual again`);
  if (before.plan !== after.plan) parts.push(`${parts.length ? "put it" : `put ${site.name}`} on ${PLAN_NAMES[after.plan]} (was ${PLAN_NAMES[before.plan]})`);
  return parts.length ? `Band CMS ${parts.join(" and ")}` : null;
}

/**
 * Set a Site's free period and Plan from the Platform admin. Plus features
 * start or stop as on the owner's Billing screen; moving to Standard first
 * needs `confirmedStandard` when anything would stop. Logged, with the
 * reason, for the Platform and the Workspace's owners; Stripe is then
 * brought in step.
 */
export async function setSiteBillingAs(
  db: Db,
  actor: SignedInPlatformStaff,
  change: SiteBillingChange,
  options: { now?: Date; gateway?: BillingGateway | null; features?: readonly PlusFeature[] } = {},
) {
  requirePlatformOwner(actor);
  const now = options.now ?? new Date();
  const features = options.features ?? PLUS_FEATURES;
  if (!isPlan(change.plan)) throw new PlatformError("plan-invalid", "plan");
  const plan = change.plan;
  const freeUntil = freeUntilFrom(change.freeUntil, now);
  const reason = change.reason.trim();
  if (!reason) throw new PlatformError("reason-missing", "reason");
  if (reason.length > 500) throw new PlatformError("reason-too-long", "reason");
  const site = await siteForPlatform(db, change.workspaceId, change.siteId, now);
  if (!site) throw new PlatformError("site-not-found");

  if (planHasPlus(site.plan) && !planHasPlus(plan) && !change.confirmedStandard) {
    const stops = await whatStopsOnStandard(db, site.id, features);
    if (stops.length > 0) throw new StandardNeedsConfirming(stops);
  }
  const summary = describe(site, site, { plan, freeUntil });
  if (!summary) return site;

  await db.transaction(async (tx) => {
    await tx.update(sites).set({ plan, freeUntil }).where(eq(sites.id, site.id));
    if (planHasPlus(site.plan) !== planHasPlus(plan)) await changePlusFeatures(tx, site.id, plan, features);
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "site.billing_changed",
      summary: summary.replace(/^Band CMS /, "").replace(/^./, (c) => c.toUpperCase()) + ` (${site.subdomain})`,
      workspace: { id: site.workspaceId, name: site.workspaceName, ownerSummary: summary },
      reason,
      details: { siteId: site.id, plan: { from: site.plan, to: plan }, freeUntil: { from: site.freeUntil?.toISOString() ?? null, to: freeUntil?.toISOString() ?? null } },
    });
  });
  log.info("platform.site.billing_changed", { workspaceId: site.workspaceId, siteId: site.id, plan, previous: site.plan, freeUntil: freeUntil?.toISOString() ?? null });
  await syncBillingAfterChange(db, site.workspaceId, options.gateway);
  return { ...site, plan, freeUntil };
}
