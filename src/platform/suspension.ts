import { eq } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import type { Db } from "../db/client";
import { workspaces } from "../db/schema";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";
import { reasonGiven, recordPlatformChange } from "./platform-log";
import { requirePlatformOwner } from "./platform-staff";
import type { SignedInPlatformStaff } from "./sign-in";

/**
 * A Platform owner suspends a Workspace, or lifts its suspension, by hand,
 * with a reason its owners see (#273). A suspension by hand stays until a
 * Platform owner lifts it, even if the Workspace pays. Lifting one for
 * non-payment while money is still owed lasts until the next daily check.
 */
async function changeSuspension(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; reason: string }, suspend: boolean) {
  requirePlatformOwner(actor);
  const reason = reasonGiven(input.reason);
  if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
  await db.transaction(async (tx) => {
    const [workspace] = await tx.select({ id: workspaces.id, name: workspaces.name, suspendedFor: workspaces.suspendedFor, closedAt: workspaces.closedAt }).from(workspaces).where(eq(workspaces.id, input.workspaceId)).for("update");
    if (!workspace) throw new PlatformError("workspace-not-found");
    if (workspace.closedAt) throw new PlatformError("workspace-closed");
    if (suspend && workspace.suspendedFor === "by-hand") throw new PlatformError("already-suspended");
    if (!suspend && workspace.suspendedFor === null) throw new PlatformError("not-suspended");
    await tx
      .update(workspaces)
      .set(suspend ? { suspendedFor: "by-hand", ...(workspace.suspendedFor ? {} : { suspendedAt: new Date() }) } : { suspendedFor: null, suspendedAt: null, closingWarnings: 0 })
      .where(eq(workspaces.id, workspace.id));
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: suspend ? "workspace.suspended" : "workspace.lifted",
      summary: suspend ? `Suspended ${workspace.name}` : `Lifted ${workspace.name}'s suspension`,
      workspace: {
        id: workspace.id,
        name: workspace.name,
        ownerSummary: suspend ? "Band CMS suspended your Workspace: its Sites are unavailable and changes can't be saved. Nothing has been deleted." : "Band CMS lifted your Workspace's suspension: its Sites are available again.",
      },
      reason,
    });
  });
  log.info(suspend ? "platform.workspace.suspended" : "platform.workspace.lifted", { workspaceId: input.workspaceId });
}

export function suspendWorkspaceAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; reason: string }) {
  return changeSuspension(db, actor, input, true);
}

export function liftSuspensionAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; reason: string }) {
  return changeSuspension(db, actor, input, false);
}
