import { and, eq } from "drizzle-orm";
import { exportArtist } from "../admin/artist-export";
import { isUuid } from "../admin/uuid";
import { closeWorkspace, deletedOn, reopenWorkspace } from "../billing/closing";
import type { BillingGateway } from "../billing/gateway";
import type { StandingOptions } from "../billing/standing";
import type { Db } from "../db/client";
import { artists, workspaces } from "../db/schema";
import { PlatformError } from "./platform-error";
import { reasonGiven, recordPlatformChange } from "./platform-log";
import { requirePlatformOwner } from "./platform-staff";
import type { SignedInPlatformStaff } from "./sign-in";

/** What a Platform owner does with Closed Workspaces (#274): close one with a reason, reopen it within 90 days, download its Artists' exports for the customer. */

type Options = StandingOptions & { gateway?: BillingGateway | null };

export async function closeWorkspaceAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; reason: string; understood: boolean }, options: Options = {}) {
  requirePlatformOwner(actor);
  const reason = reasonGiven(input.reason);
  if (!input.understood) throw new PlatformError("close-not-confirmed", "understood");
  if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
  await closeWorkspace(db, input.workspaceId, { platform: { id: actor.id, name: actor.name }, reason }, options);
}

export async function reopenWorkspaceAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; reason: string }, options: Options = {}) {
  requirePlatformOwner(actor);
  const reason = reasonGiven(input.reason);
  if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
  await reopenWorkspace(db, { id: actor.id, name: actor.name }, input.workspaceId, reason, options);
}

/**
 * One Artist's full export (the owner's own .zip, src/admin/artist-export.ts)
 * from a Closed Workspace, for its customer before everything is deleted.
 * Only while it is closed: an open Workspace's owners export their own.
 * Logged, so its owners see it was taken.
 */
export async function exportClosedArtistAs(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; artistId: string }) {
  requirePlatformOwner(actor);
  if (!isUuid(input.workspaceId) || !isUuid(input.artistId)) throw new PlatformError("workspace-not-found");
  const [found] = await db
    .select({ workspaceName: workspaces.name, closedAt: workspaces.closedAt, artistName: artists.name })
    .from(artists)
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(and(eq(artists.id, input.artistId), eq(workspaces.id, input.workspaceId)));
  if (!found) throw new PlatformError("workspace-not-found");
  if (!found.closedAt || deletedOn(found.closedAt) <= new Date()) throw new PlatformError("workspace-not-closed");
  await recordPlatformChange(db, {
    actor: { id: actor.id, name: actor.name },
    kind: "workspace.export_downloaded",
    summary: `Downloaded ${found.artistName}'s export from ${found.workspaceName}`,
    workspace: { id: input.workspaceId, name: found.workspaceName, ownerSummary: `Band CMS downloaded ${found.artistName}'s export from your closed Workspace, to pass on to you.` },
  });
  // Band CMS acting as the Workspace's owner, for this one export.
  return exportArtist(db, { id: actor.id, workspaceId: input.workspaceId, isOwner: true }, input.artistId);
}
