import { and, eq, gt, inArray, isNull } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import { emailOwners, type StandingOptions } from "../billing/standing";
import type { Db } from "../db/client";
import { platformStaff, viewAsSessions, workspaces } from "../db/schema";
import { log } from "../observability/log";
import { hashToken, newToken } from "../security/tokens";
import { PlatformError } from "./platform-error";
import { reasonGiven, recordPlatformChange } from "./platform-log";
import type { SignedInPlatformStaff } from "./sign-in";
import { ownerToViewAs, supportAccessOf } from "./support-access";

/**
 * View as (ADR 0013): Platform staff see a Workspace's admin as its owners
 * do, read-only. Needs the Workspace's Support access, or a Platform owner's
 * emergency with a reason (owners emailed at once). Started here, it hands
 * over to the admin host with a one-time link that becomes a cookie there;
 * the proxy refuses every change while that cookie is sent.
 */

/** How long one View as lasts before Platform staff start it again. */
export const VIEW_AS_MINUTES = 60;
const HANDOVER_MS = 60_000;
/** The admin-host cookie of a View as, scoped to its Workspace's path. The proxy refuses every change while it is sent. */
export const VIEW_AS_COOKIE = "bandcms_view_as";

/** Start a View as: logged for Platform staff and the Workspace's owners. Returns the admin address that hands over to it. */
export async function startViewAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; emergencyReason?: string }, options: StandingOptions & { adminOrigin: string }) {
  const now = options.now ?? new Date();
  if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
  const [workspace] = await db.select({ id: workspaces.id, name: workspaces.name, slug: workspaces.slug, closedAt: workspaces.closedAt }).from(workspaces).where(eq(workspaces.id, input.workspaceId));
  if (!workspace) throw new PlatformError("workspace-not-found");
  if (workspace.closedAt) throw new PlatformError("workspace-closed");
  if (!(await ownerToViewAs(db, workspace.id))) throw new PlatformError("no-owner");

  const access = await supportAccessOf(db, workspace.id, now);
  let reason: string | null = null;
  if (!access) {
    if (input.emergencyReason === undefined) throw new PlatformError("support-access-needed");
    if (actor.role !== "owner") throw new PlatformError("support-access-needed");
    reason = reasonGiven(input.emergencyReason);
  }
  const emergency = reason !== null;
  const handover = newToken();
  await db.transaction(async (tx) => {
    await tx.insert(viewAsSessions).values({
      workspaceId: workspace.id,
      platformStaffId: actor.id,
      handoverHash: hashToken(handover),
      handoverExpiresAt: new Date(now.getTime() + HANDOVER_MS),
      emergency,
      reason,
      expiresAt: new Date(now.getTime() + VIEW_AS_MINUTES * 60_000),
    });
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.viewed_as",
      summary: `Viewed ${workspace.name} as an owner${emergency ? " in an emergency, without Support access" : ""}`,
      workspace: {
        id: workspace.id,
        name: workspace.name,
        ownerSummary: emergency
          ? `${actor.name} at Band CMS viewed your admin as an owner, read-only, in an emergency without Support access`
          : `${actor.name} at Band CMS viewed your admin as an owner, read-only, with your Support access`,
      },
      ...(reason ? { reason } : {}),
    });
  });
  log.info("platform.view_as.started", { workspaceId: workspace.id, emergency });
  if (emergency) await emailOwners(db, workspace, "viewed-as", options, { reason: reason! });
  return `${options.adminOrigin.replace(/\/$/, "")}/${workspace.slug}/view-as?token=${encodeURIComponent(handover)}`;
}

/** Swap a hand-over link's token (once, within a minute) for the View as cookie's token. Null when it is used, late or for another Workspace (which leaves it unused). */
export async function redeemViewAs(db: Db, workspaceSlug: string, handover: string, now = new Date()) {
  if (!handover) return null;
  const token = newToken();
  const [session] = await db
    .update(viewAsSessions)
    .set({ handoverHash: null, handoverExpiresAt: null, tokenHash: hashToken(token) })
    .where(
      and(
        eq(viewAsSessions.handoverHash, hashToken(handover)),
        gt(viewAsSessions.handoverExpiresAt, now),
        isNull(viewAsSessions.tokenHash),
        inArray(viewAsSessions.workspaceId, db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, workspaceSlug))),
      ),
    )
    .returning({ expiresAt: viewAsSessions.expiresAt });
  return session ? { token, expiresAt: session.expiresAt } : null;
}

/**
 * The owner a View as shows the admin as, with who is looking: while it
 * lasts, the Workspace is open, and it still has Support access (an
 * emergency doesn't need it). Null otherwise.
 */
export async function findViewAs(db: Db, workspaceSlug: string, token: string, now = new Date()) {
  if (!token) return null;
  const [session] = await db
    .select({ workspaceId: viewAsSessions.workspaceId, emergency: viewAsSessions.emergency, expiresAt: viewAsSessions.expiresAt, by: platformStaff.name, byId: platformStaff.id, closedAt: workspaces.closedAt })
    .from(viewAsSessions)
    .innerJoin(workspaces, eq(viewAsSessions.workspaceId, workspaces.id))
    .innerJoin(platformStaff, eq(viewAsSessions.platformStaffId, platformStaff.id))
    .where(and(eq(viewAsSessions.tokenHash, hashToken(token)), eq(workspaces.slug, workspaceSlug), gt(viewAsSessions.expiresAt, now)));
  if (!session || session.closedAt) return null;
  if (!session.emergency && !(await supportAccessOf(db, session.workspaceId, now))) return null;
  const owner = await ownerToViewAs(db, session.workspaceId);
  if (!owner) return null;
  return { ...owner, viewAs: { by: session.by, byId: session.byId, expiresAt: session.expiresAt, emergency: session.emergency } };
}

/** Exit a View as: its token stops working. */
export async function endViewAs(db: Db, token: string) {
  if (!token) return;
  await db.delete(viewAsSessions).where(eq(viewAsSessions.tokenHash, hashToken(token)));
}
