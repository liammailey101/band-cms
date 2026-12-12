import { and, asc, eq, sql } from "drizzle-orm";
import { checkFieldsAsync, FormProblems, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { LINEUP_MESSAGES } from "@/admin/forms/messages";
import type { Db } from "../db/client";
import { lineupMembers } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia } from "../media/media";
import { LINEUP_RULES, mediaProblemsOf, publishProblemsOf } from "./publish-rules";
import { log } from "../observability/log";

/**
 * Line-up members (CONTEXT.md: Line-up member): the people in an Artist's
 * line-up, in an order Editors choose, current or past. Shown on all the
 * Artist's Sites (ADR 0001) as soon as saved: like the Artist profile, they
 * have no Draft.
 */

export type LineupMember = typeof lineupMembers.$inferSelect;

export type LineupMemberInput = { name: string; role: string; photo: string; bio: string; current: boolean };

const MAX_MEMBERS = 100;

/** The Artist's Line-up members in their order, for the admin. */
export async function listLineup(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  return lineupOf(db, artistId);
}

/** The Artist's Line-up members in their order, as Sites show them. */
export function lineupOf(db: Pick<Db, "select">, artistId: string) {
  return db.select().from(lineupMembers).where(eq(lineupMembers.artistId, artistId)).orderBy(asc(lineupMembers.position), asc(lineupMembers.createdAt)).limit(MAX_MEMBERS);
}

export async function findLineupMember(db: Db, actor: Actor, artistId: string, memberId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  return memberOf(db, artistId, memberId);
}

/** Add a Line-up member at the end of the line-up. */
export async function addLineupMember(db: Db, actor: Actor, artistId: string, input: LineupMemberInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const values = await memberFields(db, artistId, input);
  const member = await db.transaction(async (tx) => {
    // Locked so two members added at once don't take the same place.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lineup:${artistId}`}))`);
    const [{ count, last }] = await tx
      .select({ count: sql<number>`count(*)::int`, last: sql<number>`coalesce(max(${lineupMembers.position}), -1)::int` })
      .from(lineupMembers)
      .where(eq(lineupMembers.artistId, artistId));
    if (count >= MAX_MEMBERS) throw new WorkspaceError("lineup-full");
    const [row] = await tx.insert(lineupMembers).values({ artistId, ...values, position: last + 1 }).returning();
    return row;
  });
  log.info("lineup.member_added", { artistId, memberId: member.id });
  return member;
}

export async function updateLineupMember(db: Db, actor: Actor, artistId: string, memberId: string, input: LineupMemberInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  await memberOf(db, artistId, memberId);
  const values = await memberFields(db, artistId, input);
  await db.update(lineupMembers).set(values).where(and(eq(lineupMembers.id, memberId), eq(lineupMembers.artistId, artistId)));
  log.info("lineup.member_updated", { artistId, memberId });
}

export async function deleteLineupMember(db: Db, actor: Actor, artistId: string, memberId: string) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  await memberOf(db, artistId, memberId);
  await db.delete(lineupMembers).where(and(eq(lineupMembers.id, memberId), eq(lineupMembers.artistId, artistId)));
  log.info("lineup.member_deleted", { artistId, memberId });
}

/**
 * Put the line-up in this order: every member's id exactly once, as the
 * reorder editor posts them. Refused if the line-up changed meanwhile, so a
 * member added or deleted in another tab isn't lost or misplaced.
 */
export async function reorderLineup(db: Db, actor: Actor, artistId: string, order: string[]) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`lineup:${artistId}`}))`);
    const rows = await tx.select({ id: lineupMembers.id }).from(lineupMembers).where(eq(lineupMembers.artistId, artistId));
    const ids = order.map((id) => id.trim().toLowerCase());
    const known = new Set(rows.map((r) => r.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || !ids.every((id) => known.has(id))) {
      throw new WorkspaceError("member-order-invalid");
    }
    for (const [position, id] of ids.entries()) {
      await tx.update(lineupMembers).set({ position }).where(and(eq(lineupMembers.id, id), eq(lineupMembers.artistId, artistId)));
    }
  });
  log.info("lineup.reordered", { artistId });
}

/** What each of these members lacks (saved before the rules, or moved across from an old site), by id; members lacking nothing are left out. */
export function lineupNeedingAttention(db: Pick<Db, "select">, artistId: string, members: LineupMember[]) {
  return publishProblemsOf(db, artistId, LINEUP_RULES, members.map((member) => ({ id: member.id, draft: member })));
}

async function memberOf(db: Pick<Db, "select">, artistId: string, memberId: string) {
  if (!isUuid(memberId)) throw new WorkspaceError("member-not-found");
  const [row] = await db.select().from(lineupMembers).where(and(eq(lineupMembers.id, memberId), eq(lineupMembers.artistId, artistId)));
  if (!row) throw new WorkspaceError("member-not-found");
  return row;
}

async function memberFields(db: Pick<Db, "select">, artistId: string, input: LineupMemberInput) {
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = await checkFieldsAsync({
    name: () => need(CHECKS.name(input.name), "name"),
    role: () => need(CHECKS.name(input.role), "role", LINEUP_MESSAGES),
    photo: async () => {
      const photo = input.photo.trim().toLowerCase() || null;
      if (!photo) throw new WorkspaceError("member-photo-missing", "photo");
      const item = (await loadArtistMedia(db, artistId, [photo])).get(photo);
      if (item?.kind !== "image") throw new WorkspaceError("media-not-found", "photo");
      // WCAG 1.1.1: members show on Sites as soon as saved, so the photo must already be described (and tagged, #121).
      const problems = await mediaProblemsOf(db, artistId, [{ field: "photo", ids: [photo] }]);
      if (problems.length > 0) throw new FormProblems(problems);
      return photo;
    },
    bio: () => {
      const bio = input.bio.trim();
      if (bio.length > 5000) throw new WorkspaceError("member-invalid", "bio");
      return bio;
    },
  });
  return { ...fields, current: input.current };
}
