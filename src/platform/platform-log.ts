import { and, desc, eq, isNotNull, sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import { fetchPage, limited, type PageRequest } from "../db/paging";
import { platformLog, platformStaff } from "../db/schema";
import { log } from "../observability/log";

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
} as const;

export type PlatformLogKind = keyof typeof PLATFORM_LOG_KINDS;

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
  at?: Date;
};

/** Add an entry. Call it inside the transaction that makes the change. */
export async function recordPlatformChange(db: Writer, change: PlatformChange) {
  const actor = "script" in change.actor ? { platformStaffId: null, actorName: change.actor.script } : { platformStaffId: change.actor.id, actorName: change.actor.name };
  await db.insert(platformLog).values({
    ...actor,
    ...(change.at ? { at: change.at } : {}),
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
  return { ...paged, items: paged.items.map((e) => ({ id: e.id, at: e.at, summary: e.ownerSummary!, reason: e.reason })) };
}

function pagedEntries(db: Db, where: SQL | undefined, page?: PageRequest) {
  return fetchPage(
    page,
    async () => (await db.select({ n: sql<number>`count(*)::int` }).from(platformLog).where(where))[0].n,
    (limit, offset) => limited(db.select().from(platformLog).where(where).orderBy(desc(platformLog.at), desc(platformLog.id)).$dynamic(), limit, offset),
  );
}

/** Who has made changes, for the log's filter: current Platform staff by name. */
export function platformLogPeople(db: Db) {
  return db.select({ id: platformStaff.id, name: platformStaff.name }).from(platformStaff).orderBy(platformStaff.name);
}
