import { and, asc, desc, eq, sql } from "drizzle-orm";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import type { Db } from "../db/client";
import { pressQuotes } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { PRESS_MESSAGES } from "@/admin/forms/messages";
import { checkFields, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";

/**
 * Press quotes (CONTEXT.md: Press quote): what the press has said about an
 * Artist, with the outlet, a link to the article and its date. Shown on all
 * the Artist's Sites (ADR 0001) as soon as saved, newest first.
 */

export type PressQuote = typeof pressQuotes.$inferSelect;
export type PressQuoteInput = { outlet: string; quote: string; link: string; date: string };

/** The Artist's press quotes, newest first (undated last), for the admin. */
export async function listPressQuotes(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const { filter = {}, page } = options;
  const where = and(eq(pressQuotes.artistId, artistId), searchWhere(filter.q, pressQuotes.quote, pressQuotes.outlet));
  const order =
    filter.sort === "oldest"
      ? [sql`${pressQuotes.date} asc nulls last`, asc(pressQuotes.createdAt), asc(pressQuotes.id)]
      : filter.sort === "outlet"
        ? [asc(sql`lower(${pressQuotes.outlet})`), asc(pressQuotes.id)]
        : [sql`${pressQuotes.date} desc nulls last`, desc(pressQuotes.createdAt), desc(pressQuotes.id)];
  return fetchPage(page, () => countRows(db, pressQuotes, where), (limit, offset) =>
    limited(db.select().from(pressQuotes).where(where).orderBy(...order).$dynamic(), limit, offset),
  );
}

/** The Artist's press quotes as Sites show them: newest first, undated last. */
export function pressQuotesOf(db: Pick<Db, "select">, artistId: string, limit: number) {
  return db
    .select()
    .from(pressQuotes)
    .where(eq(pressQuotes.artistId, artistId))
    .orderBy(sql`${pressQuotes.date} desc nulls last`, desc(pressQuotes.createdAt))
    .limit(limit);
}

export async function findPressQuote(db: Db, actor: Actor, artistId: string, quoteId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  return quoteOf(db, artistId, quoteId);
}

export async function addPressQuote(db: Db, actor: Actor, artistId: string, input: PressQuoteInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  const [row] = await db.insert(pressQuotes).values({ artistId, ...quoteFields(input) }).returning();
  log.info("press.quote_added", { artistId, quoteId: row.id });
  return row;
}

export async function updatePressQuote(db: Db, actor: Actor, artistId: string, quoteId: string, input: PressQuoteInput) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  await quoteOf(db, artistId, quoteId);
  await db.update(pressQuotes).set(quoteFields(input)).where(and(eq(pressQuotes.id, quoteId), eq(pressQuotes.artistId, artistId)));
  log.info("press.quote_updated", { artistId, quoteId });
}

export async function deletePressQuote(db: Db, actor: Actor, artistId: string, quoteId: string) {
  await requireOnArtist(db, actor, artistId, "edit-live-content");
  await quoteOf(db, artistId, quoteId);
  await db.delete(pressQuotes).where(and(eq(pressQuotes.id, quoteId), eq(pressQuotes.artistId, artistId)));
  log.info("press.quote_deleted", { artistId, quoteId });
}

async function quoteOf(db: Pick<Db, "select">, artistId: string, quoteId: string) {
  if (!isUuid(quoteId)) throw new WorkspaceError("press-quote-not-found");
  const [row] = await db.select().from(pressQuotes).where(and(eq(pressQuotes.id, quoteId), eq(pressQuotes.artistId, artistId)));
  if (!row) throw new WorkspaceError("press-quote-not-found");
  return row;
}

function quoteFields(input: PressQuoteInput) {
  // Every field is checked, so a refused form lists all its problems at once.
  return checkFields({
    outlet: () => need(CHECKS.name(input.outlet), "outlet"),
    quote: () => {
      const quote = input.quote.trim();
      if (!quote || quote.length > 1000) throw new WorkspaceError("press-quote-invalid", "quote");
      return quote;
    },
    link: () => need(CHECKS.link(input.link), "link", PRESS_MESSAGES),
    date: () => need(CHECKS.date(input.date), "date", PRESS_MESSAGES),
  });
}
