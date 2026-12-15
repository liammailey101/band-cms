import { and, eq, gt } from "drizzle-orm";
import { formatSiteDate } from "../content/dates";
import type { Db } from "../db/client";
import { staff, supportAccess, viewAsSessions, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { recordPlatformChange } from "./platform-log";

/**
 * A Workspace's Support access (ADR 0013): an owner gives it for 7 days, on
 * Get help or its own button, and can withdraw it. While it lasts, Platform
 * staff may View as. Both are logged where Platform staff and the owners see.
 */

export const SUPPORT_ACCESS_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

type Owner = { staff: { id: string; name: string; isOwner: boolean }; workspace: { id: string; name: string } };

/** The Support access a Workspace has given, while it lasts; null otherwise. */
export async function supportAccessOf(db: Pick<Db, "select">, workspaceId: string, now = new Date()) {
  const [given] = await db
    .select({ expiresAt: supportAccess.expiresAt, givenAt: supportAccess.givenAt, givenByName: staff.name })
    .from(supportAccess)
    .leftJoin(staff, eq(supportAccess.givenBy, staff.id))
    .where(and(eq(supportAccess.workspaceId, workspaceId), gt(supportAccess.expiresAt, now)));
  return given ?? null;
}

/** Give (or renew) Support access for 7 days from now. Workspace owners only. */
export async function giveSupportAccess(db: Db, owner: Owner, now = new Date()) {
  if (!owner.staff.isOwner) throw new Error("Only Workspace owners give Support access");
  const expiresAt = new Date(now.getTime() + SUPPORT_ACCESS_DAYS * DAY_MS);
  await db.transaction(async (tx) => {
    await tx
      .insert(supportAccess)
      .values({ workspaceId: owner.workspace.id, givenBy: owner.staff.id, givenAt: now, expiresAt })
      .onConflictDoUpdate({ target: supportAccess.workspaceId, set: { givenBy: owner.staff.id, givenAt: now, expiresAt } });
    await recordPlatformChange(tx, {
      actor: { script: `${owner.staff.name} (Workspace owner)` },
      kind: "support_access.given",
      summary: `${owner.staff.name} gave Support access to ${owner.workspace.name} until ${formatSiteDate(expiresAt)}`,
      workspace: { id: owner.workspace.id, name: owner.workspace.name, ownerSummary: `${owner.staff.name} gave Band CMS Support access until ${formatSiteDate(expiresAt)}` },
    });
  });
  log.info("support.access_given", { workspaceId: owner.workspace.id, expiresAt: expiresAt.toISOString() });
  return expiresAt;
}

/** Withdraw Support access at once: View as sessions that relied on it end too. Workspace owners only. */
export async function withdrawSupportAccess(db: Db, owner: Owner) {
  if (!owner.staff.isOwner) throw new Error("Only Workspace owners withdraw Support access");
  const withdrawn = await db.transaction(async (tx) => {
    const gone = await tx.delete(supportAccess).where(eq(supportAccess.workspaceId, owner.workspace.id)).returning({ workspaceId: supportAccess.workspaceId });
    if (!gone.length) return false;
    await tx.delete(viewAsSessions).where(and(eq(viewAsSessions.workspaceId, owner.workspace.id), eq(viewAsSessions.emergency, false)));
    await recordPlatformChange(tx, {
      actor: { script: `${owner.staff.name} (Workspace owner)` },
      kind: "support_access.withdrawn",
      summary: `${owner.staff.name} withdrew ${owner.workspace.name}'s Support access`,
      workspace: { id: owner.workspace.id, name: owner.workspace.name, ownerSummary: `${owner.staff.name} withdrew Band CMS's Support access` },
    });
    return true;
  });
  if (withdrawn) log.info("support.access_withdrawn", { workspaceId: owner.workspace.id });
  return withdrawn;
}

/** The Workspace's owner whose view View as shows: the first owner, as every owner sees the same. */
export async function ownerToViewAs(db: Pick<Db, "select">, workspaceId: string) {
  const [owner] = await db
    .select({ staff, workspace: workspaces })
    .from(staff)
    .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id))
    .where(and(eq(staff.workspaceId, workspaceId), eq(staff.isOwner, true)))
    .orderBy(staff.createdAt)
    .limit(1);
  return owner ?? null;
}
