import { and, asc, desc, eq, exists, gte, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { ListFilter, ListFilterSpec } from "../admin/lists/list-filter";
import { isUuid } from "../admin/uuid";
import { billedSite } from "../billing/billing";
import { PLAN_NAMES, PLANS, quote, type BilledSites, type Plan } from "../billing/pricing";
import { proMonth } from "../ai/creator-purchase";
import type { Db } from "../db/client";
import { containing } from "../db/like";
import { fetchPage, limited, type PageRequest } from "../db/paging";
import {
  aiPurchases,
  artistRoles,
  artists,
  billingAccounts,
  designSessions,
  designSteps,
  helpRequests,
  sites,
  staff,
  workspaces,
} from "../db/schema";

/**
 * Workspaces as the Platform admin sees them (#269): every Workspace, its
 * status, Sites by Plan and monthly bill, and one Workspace in detail.
 */

export const WORKSPACE_STATUSES = ["active", "suspended", "closed"] as const;
export type WorkspaceStatus = (typeof WORKSPACE_STATUSES)[number];
export const WORKSPACE_STATUS_NAMES: Record<WorkspaceStatus, string> = { active: "Active", suspended: "Suspended", closed: "Closed" };

/** Closed wins over Suspended (a Workspace can be both while it is closing). */
export function workspaceStatus(workspace: { suspendedAt: Date | null; closedAt: Date | null }): WorkspaceStatus {
  return workspace.closedAt ? "closed" : workspace.suspendedAt ? "suspended" : "active";
}

/** The Workspaces list's filter bar: search, status, Plan and sort. */
export const WORKSPACE_LIST_FILTERS: ListFilterSpec = {
  search: { label: "Search Workspaces, Artists, Site addresses and Staff emails" },
  filters: [
    { name: "status", label: "Status", choices: WORKSPACE_STATUSES.map((value) => ({ value, label: WORKSPACE_STATUS_NAMES[value] })) },
    { name: "plan", label: "Has a Site on", choices: PLANS.map((value) => ({ value, label: PLAN_NAMES[value] })) },
  ],
  sorts: [
    { value: "name", label: "Name A to Z" },
    { value: "newest", label: "Newest first" },
  ],
};

const STATUS_WHERE: Record<WorkspaceStatus, SQL | undefined> = {
  active: and(isNull(workspaces.closedAt), isNull(workspaces.suspendedAt)),
  suspended: and(isNull(workspaces.closedAt), isNotNull(workspaces.suspendedAt)),
  closed: isNotNull(workspaces.closedAt),
};

function siteInWorkspace(db: Db, condition: SQL) {
  return exists(
    db
      .select({ one: sql`1` })
      .from(sites)
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(and(eq(artists.workspaceId, workspaces.id), condition)),
  );
}

function listWhere(db: Db, filter: ListFilter) {
  const q = filter.q ? containing(filter.q) : null;
  return and(
    q
      ? or(
          sql`${workspaces.name} ilike ${q}`,
          sql`${workspaces.slug} ilike ${q}`,
          exists(db.select({ one: sql`1` }).from(artists).where(and(eq(artists.workspaceId, workspaces.id), sql`${artists.name} ilike ${q}`))),
          siteInWorkspace(db, or(sql`${sites.subdomain} ilike ${q}`, sql`${sites.name} ilike ${q}`)!),
          exists(db.select({ one: sql`1` }).from(staff).where(and(eq(staff.workspaceId, workspaces.id), sql`${staff.email} ilike ${q}`))),
        )
      : undefined,
    filter.status ? STATUS_WHERE[filter.status as WorkspaceStatus] : undefined,
    filter.plan ? siteInWorkspace(db, eq(sites.plan, filter.plan as Plan)) : undefined,
  );
}

/** Sites per Workspace, by Plan: all of them, and the billed ones (no free period running at `now`). */
async function siteCounts(db: Db, workspaceIds: string[], now: Date) {
  if (workspaceIds.length === 0) return new Map<string, { all: BilledSites; billed: BilledSites; free: number }>();
  const billed = billedSite(now);
  const rows = await db
    .select({
      workspaceId: artists.workspaceId,
      plan: sites.plan,
      all: sql<number>`count(*)::int`,
      billed: sql<number>`(count(*) filter (where ${billed}))::int`,
    })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(inArray(artists.workspaceId, workspaceIds))
    .groupBy(artists.workspaceId, sites.plan);
  const counts = new Map<string, { all: BilledSites; billed: BilledSites; free: number }>();
  for (const id of workspaceIds) counts.set(id, { all: { standard: 0, plus: 0, pro: 0 }, billed: { standard: 0, plus: 0, pro: 0 }, free: 0 });
  for (const row of rows) {
    const c = counts.get(row.workspaceId)!;
    c.all[row.plan] = row.all;
    c.billed[row.plan] = row.billed;
    c.free += row.all - row.billed;
  }
  return counts;
}

/**
 * What a Workspace's billed Sites cost a month, in pence, ex-VAT, on monthly
 * billing (a yearly bill is shown as this monthly price); "custom" past the
 * priced limit, and "none" for a Closed Workspace, which is no longer billed.
 */
function monthlyBill(billed: BilledSites, status: WorkspaceStatus): number | "custom" | "none" {
  if (status === "closed") return "none";
  const priced = quote(billed, "month");
  return priced.kind === "priced" ? priced.totalPence : "custom";
}

/** Every Workspace matching the filter, a page at a time, with its status, Sites by Plan and monthly bill. */
export async function listWorkspaces(db: Db, filter: ListFilter, page: PageRequest, now = new Date()) {
  const where = listWhere(db, filter);
  const paged = await fetchPage(
    page,
    async () => (await db.select({ n: sql<number>`count(*)::int` }).from(workspaces).where(where))[0].n,
    (limit, offset) =>
      limited(
        db
          .select()
          .from(workspaces)
          .where(where)
          .orderBy(...(filter.sort === "newest" ? [desc(workspaces.createdAt)] : [asc(sql`lower(${workspaces.name})`)]), asc(workspaces.id))
          .$dynamic(),
        limit,
        offset,
      ),
  );
  const counts = await siteCounts(db, paged.items.map((w) => w.id), now);
  return {
    ...paged,
    items: paged.items.map((w) => {
      const c = counts.get(w.id)!;
      const status = workspaceStatus(w);
      return { id: w.id, name: w.name, slug: w.slug, createdAt: w.createdAt, status, sitesByPlan: c.all, freeSites: c.free, monthlyBill: monthlyBill(c.billed, status) };
    }),
  };
}

/** One Workspace for its detail page: Artists and Sites, Staff, billing, AI creator use and help requests. Null for an unknown id. */
export async function workspaceDetail(db: Db, workspaceId: string, now = new Date()) {
  if (!isUuid(workspaceId)) return null;
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, workspaceId));
  if (!workspace) return null;
  // The UK calendar month, as the Pro allowance counts it.
  const monthStart = proMonth(now).from;
  const [siteRows, people, roles, [account], purchases, [steps], help, counts] = await Promise.all([
    db
      .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, plan: sites.plan, freeUntil: sites.freeUntil, artistId: artists.id, artistName: artists.name })
      .from(artists)
      .leftJoin(sites, eq(sites.artistId, artists.id))
      .where(eq(artists.workspaceId, workspaceId))
      .orderBy(asc(artists.name), asc(sites.name)),
    db.select({ id: staff.id, name: staff.name, email: staff.email, isOwner: staff.isOwner }).from(staff).where(eq(staff.workspaceId, workspaceId)).orderBy(desc(staff.isOwner), asc(staff.name)),
    db
      .select({ staffId: artistRoles.staffId, role: artistRoles.role, artistName: artists.name })
      .from(artistRoles)
      .innerJoin(artists, eq(artistRoles.artistId, artists.id))
      .where(eq(artists.workspaceId, workspaceId))
      .orderBy(asc(artists.name)),
    db.select().from(billingAccounts).where(eq(billingAccounts.workspaceId, workspaceId)),
    db
      .select({ kind: aiPurchases.kind, status: aiPurchases.status, n: sql<number>`count(*)::int` })
      .from(aiPurchases)
      .innerJoin(sites, eq(aiPurchases.siteId, sites.id))
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(eq(artists.workspaceId, workspaceId))
      .groupBy(aiPurchases.kind, aiPurchases.status),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(designSteps)
      .innerJoin(designSessions, eq(designSteps.sessionId, designSessions.id))
      .innerJoin(sites, eq(designSessions.siteId, sites.id))
      .innerJoin(artists, eq(sites.artistId, artists.id))
      .where(and(eq(artists.workspaceId, workspaceId), gte(designSteps.createdAt, monthStart))),
    db
      .select({ id: helpRequests.id, createdAt: helpRequests.createdAt, message: helpRequests.message, priority: helpRequests.priority, staffName: staff.name })
      .from(helpRequests)
      .leftJoin(staff, eq(helpRequests.staffId, staff.id))
      .where(eq(helpRequests.workspaceId, workspaceId))
      .orderBy(desc(helpRequests.createdAt))
      .limit(10),
    siteCounts(db, [workspaceId], now),
  ]);

  const artistList = new Map<string, { id: string; name: string; sites: { id: string; name: string; subdomain: string; plan: Plan; freeUntil: Date | null }[] }>();
  for (const row of siteRows) {
    const artist = artistList.get(row.artistId) ?? { id: row.artistId, name: row.artistName, sites: [] };
    artistList.set(row.artistId, artist);
    if (row.id) artist.sites.push({ id: row.id, name: row.name!, subdomain: row.subdomain!, plan: row.plan!, freeUntil: row.freeUntil && row.freeUntil > now ? row.freeUntil : null });
  }
  const c = counts.get(workspaceId)!;
  const purchaseCount = (kind: "creator" | "steps", status: "paid" | "free") => purchases.find((p) => p.kind === kind && p.status === status)?.n ?? 0;
  const status = workspaceStatus(workspace);
  return {
    workspace: { id: workspace.id, name: workspace.name, slug: workspace.slug, createdAt: workspace.createdAt, status, suspendedAt: workspace.suspendedAt, suspendedFor: workspace.suspendedFor, closedAt: workspace.closedAt, aiPausedAt: workspace.aiPausedAt },
    artists: [...artistList.values()],
    staff: people.map((p) => ({ ...p, roles: roles.filter((r) => r.staffId === p.id).map((r) => ({ role: r.role, artistName: r.artistName })) })),
    billing: {
      interval: account?.interval ?? "month",
      status: account?.status ?? null,
      hasPaymentDetails: Boolean(account?.stripeSubscriptionId),
      stripeCustomerId: account?.stripeCustomerId ?? null,
      sitesByPlan: c.all,
      freeSites: c.free,
      monthlyBill: monthlyBill(c.billed, status),
    },
    ai: {
      creatorsPaid: purchaseCount("creator", "paid"),
      creatorsFree: purchaseCount("creator", "free"),
      stepPacksPaid: purchaseCount("steps", "paid"),
      stepPacksFree: purchaseCount("steps", "free"),
      freeCreatorsLeft: workspace.freeCreatorsLeft,
      stepsThisMonth: steps.n,
    },
    helpRequests: help,
  };
}
