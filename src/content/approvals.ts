import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  approvals,
  artists,
  gigs,
  newsPosts,
  photoGalleries,
  releases,
  staff,
  videoGalleries,
  type ApprovalStatus,
  type ContentType,
} from "../db/schema";
import { listVisibleArtists, requireOnArtist, roleAllows, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { gigName } from "./gig-names";
import { publishGig } from "./gigs";
import { publishNewsPost } from "./news";
import { publishPhotoGallery } from "./photo-galleries";
import { publishRelease } from "./releases";
import { publishVideoGallery } from "./video-galleries";

/** Puts one item's Draft live, as the Staff member approving it. */
type Publisher = (db: Db, actor: Actor, artistId: string, itemId: string) => Promise<unknown>;

/** How Approval reaches each Content type: its table, how its Draft is named in the queue, and how it goes live. */
const TYPES: Record<ContentType, { table: typeof gigs | typeof newsPosts | typeof releases | typeof photoGalleries | typeof videoGalleries; name: (draft: never) => string; publish: Publisher }> = {
  news: { table: newsPosts, name: (d: { title: string }) => d.title, publish: (db, actor, artistId, id) => publishNewsPost(db, actor, artistId, id) },
  gig: { table: gigs, name: (d: { venue: string; city: string }) => gigName(d), publish: publishGig },
  release: { table: releases, name: (d: { title: string }) => d.title, publish: publishRelease },
  "photo-gallery": { table: photoGalleries, name: (d: { title: string }) => d.title, publish: publishPhotoGallery },
  "video-gallery": { table: videoGalleries, name: (d: { title: string }) => d.title, publish: publishVideoGallery },
};

/** Where one item stands with Approval, for its edit screen; null when nothing is waiting or sent back. */
export type ItemApproval = { status: ApprovalStatus; note: string; submittedAt: Date };

/** One Draft in the Approval queue. */
export type QueuedApproval = {
  id: string;
  artistId: string;
  artistName: string;
  contentType: ContentType;
  itemId: string;
  name: string;
  /** Whether the item is already live, so this Draft changes it rather than adds it. */
  live: boolean;
  submittedBy: string | null;
  submittedAt: Date;
};

/** The item, if it is this Artist's and has something to approve: a Draft, or nothing live yet. */
async function itemForApproval(db: Db, artistId: string, contentType: ContentType, itemId: string) {
  const { table } = TYPES[contentType];
  if (!isUuid(itemId)) throw new WorkspaceError("item-not-found");
  const [row] = await db
    .select({ id: table.id, publishedAt: table.publishedAt, hasDraft: isNotNull(table.draft) })
    .from(table)
    .where(and(eq(table.id, itemId), eq(table.artistId, artistId)));
  if (!row) throw new WorkspaceError("item-not-found");
  return row;
}

/**
 * Ask Staff to approve this Draft. The contributor's earlier note from Staff,
 * if it was sent back, is cleared: it is waiting again.
 */
export async function submitForApproval(db: Db, actor: Actor, artistId: string, contentType: ContentType, itemId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const item = await itemForApproval(db, artistId, contentType, itemId);
  if (item.publishedAt && !item.hasDraft) throw new WorkspaceError("nothing-to-approve");
  const values = { status: "pending" as const, submittedBy: actor.id, submittedAt: new Date(), note: "", decidedBy: null, decidedAt: null };
  await db
    .insert(approvals)
    .values({ artistId, contentType, itemId: item.id, ...values })
    .onConflictDoUpdate({ target: [approvals.contentType, approvals.itemId], set: values });
  log.info("approval.submitted", { artistId, contentType, itemId: item.id, staffId: actor.id });
}

/** The Approval waiting on one item, checked to be this Artist's. */
async function pendingApproval(db: Db, actor: Actor, approvalId: string) {
  if (!isUuid(approvalId)) throw new WorkspaceError("approval-not-found");
  const [found] = await db
    .select({ id: approvals.id, artistId: approvals.artistId, contentType: approvals.contentType, itemId: approvals.itemId, status: approvals.status })
    .from(approvals)
    .innerJoin(artists, eq(artists.id, approvals.artistId))
    .where(and(eq(approvals.id, approvalId), eq(artists.workspaceId, actor.workspaceId)));
  if (!found || found.status !== "pending") throw new WorkspaceError("approval-not-found");
  await requireOnArtist(db, actor, found.artistId, "approve-content");
  return found;
}

/** Approve the Draft: it goes live on every Site of the Artist, and the Approval is over. */
export async function approve(db: Db, actor: Actor, approvalId: string) {
  const found = await pendingApproval(db, actor, approvalId);
  await TYPES[found.contentType].publish(db, actor, found.artistId, found.itemId);
  log.info("approval.approved", { artistId: found.artistId, contentType: found.contentType, itemId: found.itemId, staffId: actor.id });
  return found;
}

/** Send the Draft back to its contributor with a note saying what to change. It stays a Draft. */
export async function sendBack(db: Db, actor: Actor, approvalId: string, note: string) {
  const found = await pendingApproval(db, actor, approvalId);
  const trimmed = note.trim();
  if (!trimmed) throw new WorkspaceError("note-missing", "note");
  if (trimmed.length > 2000) throw new WorkspaceError("note-too-long", "note");
  await db
    .update(approvals)
    .set({ status: "sent-back", note: trimmed, decidedBy: actor.id, decidedAt: new Date() })
    .where(eq(approvals.id, found.id));
  log.info("approval.sent_back", { artistId: found.artistId, contentType: found.contentType, itemId: found.itemId, staffId: actor.id });
  return found;
}

/** Where one item stands with Approval. The caller has already checked the Staff member may see the item. */
export async function approvalOf(db: Pick<Db, "select">, contentType: ContentType, itemId: string): Promise<ItemApproval | null> {
  const [found] = await db
    .select({ status: approvals.status, note: approvals.note, submittedAt: approvals.submittedAt })
    .from(approvals)
    .where(and(eq(approvals.contentType, contentType), eq(approvals.itemId, itemId)));
  return found ?? null;
}

/** Every Draft waiting for this Staff member's Approval, oldest first, across the Artists they may approve for. */
export async function approvalQueue(db: Db, actor: Actor): Promise<QueuedApproval[]> {
  const approvable = (await listVisibleArtists(db, actor)).filter((artist) => roleAllows(artist.access, "approve-content"));
  if (approvable.length === 0) return [];
  const rows = await db
    .select({
      id: approvals.id,
      artistId: approvals.artistId,
      artistName: artists.name,
      contentType: approvals.contentType,
      itemId: approvals.itemId,
      submittedBy: staff.email,
      submittedAt: approvals.submittedAt,
    })
    .from(approvals)
    .innerJoin(artists, eq(artists.id, approvals.artistId))
    .leftJoin(staff, eq(staff.id, approvals.submittedBy))
    .where(
      and(
        eq(approvals.status, "pending"),
        inArray(
          approvals.artistId,
          approvable.map((artist) => artist.id),
        ),
      ),
    )
    .orderBy(asc(approvals.submittedAt), asc(approvals.id));
  const names = await itemNames(db, rows);
  return rows.flatMap((row) => {
    const item = names.get(`${row.contentType}:${row.itemId}`);
    return item ? [{ ...row, ...item }] : [];
  });
}

/** Each queued item's name, from its Draft (or what is live when it has none), and whether it is live. */
async function itemNames(db: Db, rows: { contentType: ContentType; itemId: string }[]) {
  const names = new Map<string, { name: string; live: boolean }>();
  for (const contentType of Object.keys(TYPES) as ContentType[]) {
    const ids = rows.filter((row) => row.contentType === contentType).map((row) => row.itemId);
    if (ids.length === 0) continue;
    const { table, name } = TYPES[contentType];
    const items = await db
      .select({ id: table.id, row: sql<Record<string, unknown>>`coalesce(${table.draft}, to_jsonb(${table}))`, publishedAt: table.publishedAt })
      .from(table)
      .where(inArray(table.id, ids));
    for (const item of items) names.set(`${contentType}:${item.id}`, { name: name(item.row as never), live: item.publishedAt !== null });
  }
  return names;
}
