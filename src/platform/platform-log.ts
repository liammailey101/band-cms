import { and, desc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { fetchPage, limited, type PageRequest } from "../db/paging";
import type { ListFilterSpec } from "../admin/lists/list-filter";
import { platformLog, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";

/**
 * The Platform log (CONTEXT.md): every Platform admin change goes through
 * `recordPlatformChange`, in the same transaction as the change, so a change
 * and its entry stand or fall together. Entries can't be edited or deleted
 * (a database trigger) and are kept 6 years.
 */

/** Every kind of entry, with what the Platform log's filter calls it. Later Platform admin actions add theirs here. */
export const PLATFORM_LOG_KINDS = {
  "staff.added": "Platform staff added",
  "staff.role_changed": "Platform staff role changed",
  "staff.removed": "Platform staff removed",
  "staff.second_step_reset": "Second step reset",
  "workspace.created": "Workspace created",
  "workspace.owner_invited": "Owner invited",
  "workspace.invitation_resent": "Invitation sent again",
  "workspace.invitation_cancelled": "Invitation cancelled",
  "workspace.free_builds_given": "Free AI builds given",
  "workspace.suspended": "Workspace suspended",
  "workspace.lifted": "Suspension lifted",
  "workspace.closed": "Workspace closed",
  "workspace.reopened": "Workspace reopened",
  "workspace.deleted": "Closed Workspace deleted",
  "workspace.export_downloaded": "Artist export downloaded",
  "support_access.given": "Support access given",
  "support_access.withdrawn": "Support access withdrawn",
  "workspace.viewed_as": "Viewed as an owner",
  "help_request.closed": "Help request closed",
  "ai.budget_set": "AI budget set",
  "ai.paused": "AI site creator paused",
  "ai.resumed": "AI site creator running again",
  "help_request.reopened": "Help request opened again",
  "site.billing_changed": "Site's free period or Plan changed",
} as const;

export type PlatformLogKind = keyof typeof PLATFORM_LOG_KINDS;

/** The reason typed for a change the Workspace's owners will see: required, at most 500 characters. */
export function reasonGiven(typed: string) {
  const reason = typed.trim();
  if (!reason) throw new PlatformError("reason-missing", "reason");
  if (reason.length > 500) throw new PlatformError("reason-too-long", "reason");
  return reason;
}

/** Who made a change: a Platform staff member, or a named script or job. */
export type PlatformActor = { id: string; name: string } | { script: string };

type Writer = Pick<Db, "insert">;

export type PlatformChange = {
  actor: PlatformActor;
  kind: PlatformLogKind;
  /** What changed, in plain words for Platform staff. */
  summary: string;
  /** The Workspace it is about, and what its owners are told, in plain words ("Band CMS made Site X free until 10 Dec 2027"). */
  workspace?: { id: string; name: string; ownerSummary?: string };
  reason?: string;
  details?: Record<string, unknown>;
};

/** Add an entry. Call it inside the transaction that makes the change. */
export async function recordPlatformChange(db: Writer, change: PlatformChange) {
  const actor = "script" in change.actor ? { platformStaffId: null, actorName: change.actor.script } : { platformStaffId: change.actor.id, actorName: change.actor.name };
  await db.insert(platformLog).values({
    ...actor,
    workspaceId: change.workspace?.id ?? null,
    workspaceName: change.workspace?.name ?? null,
    kind: change.kind,
    summary: change.summary,
    ownerSummary: change.workspace?.ownerSummary ?? null,
    reason: change.reason?.trim() || null,
    details: change.details ?? {},
  });
  log.info("platform.log.recorded", { kind: change.kind, workspaceId: change.workspace?.id ?? null });
}

export type PlatformLogFilter = { workspaceId?: string; platformStaffId?: string; kind?: string };


/** The Platform log, newest first, filtered by Workspace, Platform staff member and kind. */
export function listPlatformLog(db: Db, filter: PlatformLogFilter, page?: PageRequest) {
  const where = and(
    filter.workspaceId ? eq(platformLog.workspaceId, filter.workspaceId) : undefined,
    filter.platformStaffId ? eq(platformLog.platformStaffId, filter.platformStaffId) : undefined,
    filter.kind ? eq(platformLog.kind, filter.kind) : undefined,
  );
  return pagedEntries(db, where, page);
}

/** What a Workspace's owners see of the Platform log: entries about their Workspace that have owner wording, newest first. */
export async function listOwnerPlatformLog(db: Db, workspaceId: string, page?: PageRequest) {
  const paged = await pagedEntries(db, and(eq(platformLog.workspaceId, workspaceId), isNotNull(platformLog.ownerSummary)), page);
  return { ...paged, items: paged.items.flatMap((e) => (e.ownerSummary === null ? [] : [{ id: e.id, at: e.at, ownerSummary: e.ownerSummary, reason: e.reason }])) };
}

function pagedEntries(db: Db, where: SQL | undefined, page?: PageRequest) {
  return fetchPage(
    page,
    async () => (await db.select({ n: sql<number>`count(*)::int` }).from(platformLog).where(where))[0].n,
    (limit, offset) => limited(db.select().from(platformLog).where(where).orderBy(desc(platformLog.at), desc(platformLog.id)).$dynamic(), limit, offset),
  );
}

/**
 * The Platform log's filter bar: Workspace, who made the change (anyone in
 * the log, removed Platform staff too) and kind. Choices come from the
 * database, so a value in the address is used only if it is one of them.
 */
export async function platformLogFilterSpec(db: Db): Promise<ListFilterSpec> {
  const [people, allWorkspaces] = await Promise.all([
    db
      .selectDistinctOn([platformLog.platformStaffId], { id: platformLog.platformStaffId, name: platformLog.actorName })
      .from(platformLog)
      .where(isNotNull(platformLog.platformStaffId))
      .orderBy(platformLog.platformStaffId, desc(platformLog.at)),
    db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).orderBy(workspaces.name),
  ]);
  return {
    filters: [
      { name: "workspace", label: "Workspace", choices: allWorkspaces.map((w) => ({ value: w.id, label: w.name })) },
      { name: "by", label: "Changed by", choices: people.map((p) => ({ value: p.id!, label: p.name })).sort((a, b) => a.label.localeCompare(b.label)) },
      { name: "kind", label: "Kind", choices: Object.entries(PLATFORM_LOG_KINDS).map(([value, label]) => ({ value, label })) },
    ],
    sorts: [{ value: "newest", label: "Newest first" }],
  };
}
