import { and, asc, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import type { Db } from "../db/client";
import { artists, presaleCodes } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { PRESALE_MESSAGES } from "@/admin/forms/messages";
import { checkFields, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { log } from "../observability/log";

/**
 * Presale codes (CONTEXT.md: Presale code): codes Staff give an Artist's Fans
 * for early tickets. Signed-in Fans see them on every Site of the Artist as
 * soon as they are saved, until their last day; nobody else ever does.
 */

export type PresaleCode = typeof presaleCodes.$inferSelect;
export type PresaleCodeInput = { title: string; code: string; details: string; link: string; showUntil: string };

/** The Artist whose presale codes these admin screens manage, for Staff who may manage them. */
export async function presaleCodesArtist(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  return artist;
}

/** The Artist's presale codes, newest first, for the admin. */
export async function listPresaleCodes(db: Db, actor: Actor, artistId: string, page?: PageRequest) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  const where = eq(presaleCodes.artistId, artistId);
  return fetchPage(page, () => countRows(db, presaleCodes, where), (limit, offset) =>
    limited(db.select().from(presaleCodes).where(where).orderBy(desc(presaleCodes.createdAt), desc(presaleCodes.id)).$dynamic(), limit, offset),
  );
}

/**
 * The codes a signed-in Fan sees: not past their last day (`today`, the
 * Site's date), soonest-ending first, then those with no end. Only ever
 * called for a signed-in Fan of this Artist.
 */
export function presaleCodesForFans(db: Pick<Db, "select">, artistId: string, today: string) {
  return db
    .select({ id: presaleCodes.id, title: presaleCodes.title, code: presaleCodes.code, details: presaleCodes.details, link: presaleCodes.link, showUntil: presaleCodes.showUntil })
    .from(presaleCodes)
    .where(and(eq(presaleCodes.artistId, artistId), or(isNull(presaleCodes.showUntil), gte(presaleCodes.showUntil, today))))
    .orderBy(sql`${presaleCodes.showUntil} asc nulls last`, asc(presaleCodes.title))
    .limit(50);
}

export async function findPresaleCode(db: Db, actor: Actor, artistId: string, codeId: string) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  return codeOf(db, artistId, codeId);
}

export async function addPresaleCode(db: Db, actor: Actor, artistId: string, input: PresaleCodeInput) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  const [row] = await db.insert(presaleCodes).values({ artistId, ...codeFields(input) }).returning();
  log.info("presale.code_added", { artistId, presaleCodeId: row.id });
  return row;
}

export async function updatePresaleCode(db: Db, actor: Actor, artistId: string, codeId: string, input: PresaleCodeInput) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  await codeOf(db, artistId, codeId);
  await db.update(presaleCodes).set(codeFields(input)).where(and(eq(presaleCodes.id, codeId), eq(presaleCodes.artistId, artistId)));
  log.info("presale.code_updated", { artistId, presaleCodeId: codeId });
}

export async function deletePresaleCode(db: Db, actor: Actor, artistId: string, codeId: string) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  await codeOf(db, artistId, codeId);
  await db.delete(presaleCodes).where(and(eq(presaleCodes.id, codeId), eq(presaleCodes.artistId, artistId)));
  log.info("presale.code_deleted", { artistId, presaleCodeId: codeId });
}

async function codeOf(db: Pick<Db, "select">, artistId: string, codeId: string) {
  if (!isUuid(codeId)) throw new WorkspaceError("presale-code-not-found");
  const [row] = await db.select().from(presaleCodes).where(and(eq(presaleCodes.id, codeId), eq(presaleCodes.artistId, artistId)));
  if (!row) throw new WorkspaceError("presale-code-not-found");
  return row;
}

function codeFields(input: PresaleCodeInput) {
  // Every field is checked, so a refused form lists all its problems at once.
  return checkFields({
    title: () => need(CHECKS.name(input.title), "title", PRESALE_MESSAGES),
    code: () => {
      const code = input.code.trim();
      if (!code || code.length > 100) throw new WorkspaceError("presale-code-invalid", "code");
      return code;
    },
    details: () => {
      const details = input.details.trim();
      if (details.length > 1000) throw new WorkspaceError("presale-code-invalid", "details");
      return details;
    },
    link: () => need(CHECKS.link(input.link), "link", PRESALE_MESSAGES),
    showUntil: () => need(CHECKS.date(input.showUntil), "showUntil", PRESALE_MESSAGES),
  });
}
