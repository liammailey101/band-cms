import { and, eq } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import { syncBillingAfterChange } from "../billing/billing";
import type { BillingGateway } from "../billing/gateway";
import { changePlusFeatures, PLUS_FEATURES, planHasPlus, type PlusFeature } from "../billing/plan";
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
export async function siteForPlatform(db: Pick<Db, "select">, workspaceId: string, siteId: string, now = new Date(), options: { lock?: boolean } = {}) {
  if (!isUuid(workspaceId) || !isUuid(siteId)) return null;
  const query = db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, plan: sites.plan, freeUntil: sites.freeUntil, artistName: artists.name, workspaceId: workspaces.id, workspaceName: workspaces.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(and(eq(sites.id, siteId), eq(workspaces.id, workspaceId)));
  const [site] = options.lock ? await query.for("update", { of: sites }) : await query;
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
  /** Leaving Plus or Pro for Standard: the Platform owner has seen what stops (`stopsOnStandard`) and ticked to confirm. */
  confirmedStandard: boolean;
};

function freeUntilFrom(typed: string, now: Date) {
  if (!typed.trim()) return null;
  const until = /^\d{4}-\d{2}-\d{2}$/.test(typed.trim()) ? parseSiteDateTime(`${typed.trim()}T00:00`) : null;
  if (!until) throw new PlatformError("date-invalid", "freeUntil");
  if (until <= now) throw new PlatformError("date-not-future", "freeUntil");
  return until;
}

/** What changed, in words that follow "Band CMS" for owners, such as "made Undertones free until 10 December 2027 and put it on Pro (was Standard)". Null when nothing did. */
function changeInWords(site: { name: string }, before: { plan: Plan; freeUntil: Date | null }, after: { plan: Plan; freeUntil: Date | null }) {
  const parts: string[] = [];
  if ((before.freeUntil?.getTime() ?? null) !== (after.freeUntil?.getTime() ?? null)) {
    parts.push(after.freeUntil ? `made ${site.name} free until ${formatSiteDate(after.freeUntil)}` : `made ${site.name} billed as usual again`);
  }
  if (before.plan !== after.plan) parts.push(`${parts.length ? "put it" : `put ${site.name}`} on ${PLAN_NAMES[after.plan]} (was ${PLAN_NAMES[before.plan]})`);
  return parts.length ? parts.join(" and ") : null;
}

/**
 * Set a Site's free period and Plan from the Platform admin. Plus features
 * start or stop as on the owner's Billing screen; leaving Plus or Pro for
 * Standard needs `confirmedStandard`. The Site is read and changed under a
 * row lock, so a Plan the owner changes meanwhile is never overwritten
 * unseen. Logged, with the reason, for the Platform and the Workspace's
 * owners; Stripe is then brought in step. Says whether anything changed.
 */
export async function setSiteBillingAs(
  db: Db,
  actor: SignedInPlatformStaff,
  change: SiteBillingChange,
  options: { now?: Date; gateway?: BillingGateway | null; features?: readonly PlusFeature[] } = {},
) {
  requirePlatformOwner(actor);
  const now = options.now ?? new Date();
  if (!isPlan(change.plan)) throw new PlatformError("plan-invalid", "plan");
  const plan = change.plan;
  const freeUntil = freeUntilFrom(change.freeUntil, now);
  const reason = change.reason.trim();
  if (!reason) throw new PlatformError("reason-missing", "reason");
  if (reason.length > 500) throw new PlatformError("reason-too-long", "reason");

  const changed = await db.transaction(async (tx) => {
    const site = await siteForPlatform(tx, change.workspaceId, change.siteId, now, { lock: true });
    if (!site) throw new PlatformError("site-not-found");
    if (planHasPlus(site.plan) && !planHasPlus(plan) && !change.confirmedStandard) throw new PlatformError("standard-needs-confirming", "confirmedStandard");
    const words = changeInWords(site, site, { plan, freeUntil });
    if (!words) return null;
    await tx.update(sites).set({ plan, freeUntil }).where(eq(sites.id, site.id));
    if (planHasPlus(site.plan) !== planHasPlus(plan)) await changePlusFeatures(tx, site.id, plan, options.features ?? PLUS_FEATURES);
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "site.billing_changed",
      summary: `${words[0].toUpperCase()}${words.slice(1)} (${site.subdomain})`,
      workspace: { id: site.workspaceId, name: site.workspaceName, ownerSummary: `Band CMS ${words}` },
      reason,
      details: { siteId: site.id, plan: { from: site.plan, to: plan }, freeUntil: { from: site.freeUntil?.toISOString() ?? null, to: freeUntil?.toISOString() ?? null } },
    });
    return site;
  });
  if (!changed) return false;
  log.info("platform.site.billing_changed", { workspaceId: changed.workspaceId, siteId: changed.id, plan, previous: changed.plan, freeUntil: freeUntil?.toISOString() ?? null });
  await syncBillingAfterChange(db, changed.workspaceId, options.gateway);
  return true;
}
