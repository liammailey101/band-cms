import { eq } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import { grantFreeCreators } from "../ai/creator-purchase";
import type { Db } from "../db/client";
import { workspaces } from "../db/schema";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";
import { reasonGiven, recordPlatformChange } from "./platform-log";
import { requirePlatformOwner } from "./platform-staff";
import type { SignedInPlatformStaff } from "./sign-in";

/** The most free builds given at once: a typo guard, not a business rule. */
export const MOST_FREE_BUILDS_AT_ONCE = 20;

/**
 * A Platform owner gives a Workspace free builds of the AI site creator
 * (#272), as for the pilot's two: its owners use them on Sites of their
 * choosing. With a reason the owners see; replaces the
 * `billing:free-creators` script. Returns how many the Workspace now has left.
 */
export async function giveFreeBuildsAs(
  db: Db,
  actor: SignedInPlatformStaff,
  input: { workspaceId: string; count: string; reason: string },
) {
  requirePlatformOwner(actor);
  const typed = input.count.trim();
  const count = /^\d{1,2}$/.test(typed) ? Number(typed) : NaN;
  if (!(count >= 1 && count <= MOST_FREE_BUILDS_AT_ONCE))
    throw new PlatformError("free-builds-invalid", "count");
  const reason = reasonGiven(input.reason);
  if (!isUuid(input.workspaceId))
    throw new PlatformError("workspace-not-found");

  const left = await db.transaction(async (tx) => {
    const [workspace] = await tx
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, input.workspaceId))
      .for("update");
    if (!workspace) throw new PlatformError("workspace-not-found");
    const left = await grantFreeCreators(tx, workspace.id, count);
    const builds = count === 1 ? "1 free build" : `${count} free builds`;
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.free_builds_given",
      summary: `Gave ${workspace.name} ${builds} of the AI site creator (${left} left)`,
      workspace: {
        id: workspace.id,
        name: workspace.name,
        ownerSummary: `Band CMS gave you ${builds} of the AI site creator, to use on Sites of your choosing (${left} left)`,
      },
      reason,
      details: { count, left },
    });
    return left;
  });
  log.info("platform.workspace.free_builds_given", {
    workspaceId: input.workspaceId,
    count,
    left,
  });
  return left;
}
