import { isoSiteDate } from "../content/dates";
import { and, asc, desc, eq, gte, isNull, or, sql } from "drizzle-orm";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import type { Db } from "../db/client";
import { artists, presaleCodes } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { PRESALE_MESSAGES } from "@/admin/forms/messages";
import { checkFields, need, type FormProblem } from "@/admin/forms/problems";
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
export async function listPresaleCodes(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest; now?: Date } = {}) {
  await requireOnArtist(db, actor, artistId, "manage-presale-codes");
  const { filter = {}, page } = options;
  const today = isoSiteDate(options.now ?? new Date());
  const where = and(
    eq(presaleCodes.artistId, artistId),
    searchWhere(filter.q, presaleCodes.title, presaleCodes.code),
    filter.showing === "now" ? or(isNull(presaleCodes.showUntil), gte(presaleCodes.showUntil, today)) : undefined,
    filter.showing === "ended" ? sql`${presaleCodes.showUntil} < ${today}` : undefined,
  );
  const order =
    filter.sort === "oldest"
      ? [asc(presaleCodes.createdAt), asc(presaleCodes.id)]
      : filter.sort === "title"
        ? [asc(sql`lower(${presaleCodes.title})`), asc(presaleCodes.id)]
        : [desc(presaleCodes.createdAt), desc(presaleCodes.id)];
  return fetchPage(page, () => countRows(db, presaleCodes, where), (limit, offset) =>
    limited(db.select().from(presaleCodes).where(where).orderBy(...order).$dynamic(), limit, offset),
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

/** What a presale code saved before every code needed a last day lacks (#121): it stays shown until it gets one. */
export function presaleCodeProblems(code: Pick<PresaleCode, "showUntil">): FormProblem[] {
  return code.showUntil ? [] : [{ field: "showUntil", code: "presale-date-invalid" }];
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
    showUntil: () => need(CHECKS.requiredDate(input.showUntil), "showUntil", PRESALE_MESSAGES),
  });
}
