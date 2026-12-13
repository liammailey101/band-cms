import { and, eq, inArray } from "drizzle-orm";
import { accessToArtist, requireOnArtist, roleAllows, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { approvals, sites, socialAccounts, socialPostRequests, type SocialNetwork } from "../db/schema";
import { log } from "../observability/log";
import { socialPostingAvailable } from "./availability";
import type { PostableType } from "./compose";
import { sendSocialPost, SOCIAL_NETWORK_ORDER, socialPanelOf, type SendDeps, type SendResult, type SocialPanel } from "./posts";

/**
 * A Social post an Artist contributor sets up with a Draft that needs
 * Approval (CONTEXT.md: Social post). It waits with the item's Approval,
 * goes out when owners or Editors approve the item (or at its time, if that
 * is later), and is dropped when the Draft is sent back. It goes with the
 * Approval in every other case too: the item published another way,
 * deleted, or its Draft changed.
 */

type Options = { now?: Date };

export type SocialRequest = { networks: SocialNetwork[]; texts: Partial<Record<SocialNetwork, string>>; siteId: string | null; sendAt: Date | null };

/**
 * The Social post panel for a contributor's submit screen, with what they
 * asked for last time, or null when it isn't offered (no Plus Main Site, no
 * Social account, or the Staff member publishes directly).
 */
export async function socialRequestPanelFor(db: Db, actor: Actor, artistId: string, contentType: PostableType, itemId: string, options: { hasImage?: boolean } = {}) {
  const access = await accessToArtist(db, actor, artistId);
  if (!roleAllows(access, "edit-content") || roleAllows(access, "publish-content")) return null;
  // TikTok isn't offered to contributors (see requestSocialPost), so its creator info isn't read either.
  const full = await socialPanelOf(db, artistId, contentType, itemId, { ...options, tiktok: null });
  const panel = full && { ...full, accounts: full.accounts.filter((a) => a.network !== "tiktok"), tiktok: null };
  if (!panel || panel.accounts.length === 0) return null;
  const [row] = await db.select().from(socialPostRequests).where(and(eq(socialPostRequests.contentType, contentType), eq(socialPostRequests.itemId, itemId)));
  if (!row) return { panel, request: null };
  const request: SocialRequest = { networks: row.networks, texts: row.texts, siteId: row.siteId, sendAt: row.sendAt };
  return {
    panel: contributorPanel(panel, request),
    request,
  };
}

/** The panel with the networks the contributor asked for last time ticked. */
function contributorPanel(panel: SocialPanel, request: SocialRequest): SocialPanel {
  return { ...panel, accounts: panel.accounts.map((a) => ({ ...a, ticked: a.blocked === null && request.networks.includes(a.network) })) };
}

/**
 * Just after a Draft was submitted for Approval: keep the Social post the
 * contributor set up with it, replacing an earlier one, or drop an earlier
 * one when they ticked nothing. Only the Artist's connected networks and
 * Sites are kept.
 */
export async function requestSocialPost(db: Db, actor: Actor, artistId: string, contentType: PostableType, itemId: string, input: SocialRequest | { networks: string[]; texts: SocialRequest["texts"]; siteId: string | null; sendAt: Date | null }) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const [approval] = await db
    .select({ id: approvals.id })
    .from(approvals)
    .where(and(eq(approvals.artistId, artistId), eq(approvals.contentType, contentType), eq(approvals.itemId, itemId), eq(approvals.status, "pending")));
  if (!approval) throw new WorkspaceError("approval-not-found");
  const connected = await db.select({ network: socialAccounts.network }).from(socialAccounts).where(eq(socialAccounts.artistId, artistId));
  // TikTok wants its poster's own choices and consent each time, so contributors can't set it up for someone else to send.
  const networks = SOCIAL_NETWORK_ORDER.filter((n) => n !== "tiktok" && input.networks.includes(n) && connected.some((c) => c.network === n));
  if (networks.length === 0) {
    await db.delete(socialPostRequests).where(eq(socialPostRequests.approvalId, approval.id));
    return;
  }
  if (!(await socialPostingAvailable(db, artistId))) throw new WorkspaceError("social-needs-plus");
  if (input.siteId) {
    const [site] = isUuid(input.siteId) ? await db.select({ id: sites.id }).from(sites).where(and(eq(sites.id, input.siteId), eq(sites.artistId, artistId))) : [];
    if (!site) throw new WorkspaceError("site-not-found", "socialSite");
  }
  const values = { approvalId: approval.id, artistId, contentType, itemId, networks, texts: input.texts, siteId: input.siteId, sendAt: input.sendAt, requestedBy: actor.id, createdAt: new Date() };
  await db.insert(socialPostRequests).values(values).onConflictDoUpdate({ target: socialPostRequests.approvalId, set: values });
  log.info("social.requested", { artistId, contentType, itemId, networks });
}

/** The Draft was sent back: its Social post won't go. */
export async function dropSocialPostRequest(db: Pick<Db, "delete">, approvalId: string) {
  await db.delete(socialPostRequests).where(eq(socialPostRequests.approvalId, approvalId));
}

/** The Social post waiting with an Approval, read before approving it (approving ends the Approval, and the request with it). */
export async function socialRequestOfApproval(db: Pick<Db, "select">, approvalId: string) {
  if (!isUuid(approvalId)) return null;
  const [row] = await db.select().from(socialPostRequests).where(eq(socialPostRequests.approvalId, approvalId));
  return row ?? null;
}

export type ApprovedSocialPost = { sent: SendResult } | { refused: WorkspaceError };

/**
 * The item was approved: send (or schedule) the Social post its contributor
 * set up, as the approver, who hears of failures. A time already past means
 * now. A refusal (social posting no longer available, the networks gone) is
 * returned for the approver to see; nothing is in the social log then.
 */
export async function sendRequestedSocialPost(
  db: Db,
  approver: Actor,
  request: typeof socialPostRequests.$inferSelect,
  adminOrigin: string,
  deps: SendDeps,
  options: Options = {},
): Promise<ApprovedSocialPost> {
  try {
    const sent = await sendSocialPost(
      db,
      approver,
      request.artistId,
      { contentType: request.contentType as PostableType, itemId: request.itemId, networks: request.networks, texts: request.texts, siteId: request.siteId, sendAt: request.sendAt, adminOrigin },
      deps,
      { now: options.now },
    );
    log.info("social.request_sent", { artistId: request.artistId, contentType: request.contentType, itemId: request.itemId, postId: sent.postId });
    return { sent };
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    log.info("social.request_refused", { artistId: request.artistId, contentType: request.contentType, itemId: request.itemId, code: error.code });
    return { refused: error };
  }
}

/** The Social posts waiting with these Approvals, for the Approval queue. */
export async function socialRequestsFor(db: Pick<Db, "select">, approvalIds: string[]) {
  const rows = approvalIds.length ? await db.select().from(socialPostRequests).where(inArray(socialPostRequests.approvalId, approvalIds)) : [];
  return new Map(rows.map((row) => [row.approvalId, { networks: row.networks, sendAt: row.sendAt } as const]));
}
