import { and, asc, desc, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { approvals, type ContentType } from "../db/schema";

/**
 * The SQL behind a Content list's filter bar: its status, search, year and sort, read as the
 * Staff see each item (its Draft where it has one). Each returns undefined when not in use,
 * so the conditions go straight into `and(...)`.
 */

type ContentColumns = { id: PgColumn; publishedAt: PgColumn; draft: PgColumn };

/**
 * Items at a status: live (with no unpublished changes), draft (never published), changed (live with
 * unpublished changes), waiting (for Approval), needing attention (`attention`: the ids of live items breaking
 * the publish rules) or, for News with `now`, scheduled (to go live later).
 */
export function contentStatusWhere(
  table: ContentColumns,
  contentType: ContentType,
  status: string | undefined,
  { now, attention }: { now?: Date; attention?: string[] } = {},
): SQL | undefined {
  const isLive = now ? sql`${table.publishedAt} <= ${now}` : isNotNull(table.publishedAt);
  switch (status) {
    case "live":
      return and(isLive, isNull(table.draft));
    case "draft":
      return isNull(table.publishedAt);
    case "changed":
      return and(isLive, isNotNull(table.draft));
    case "scheduled":
      return now ? sql`${table.publishedAt} > ${now}` : undefined;
    case "waiting":
      return sql`exists (select 1 from ${approvals} where ${approvals.contentType} = ${contentType} and ${approvals.itemId} = ${table.id} and ${approvals.status} = 'pending')`;
    case "attention":
      // Live items that break the publish rules (#121), found by the Content type's own rules.
      return attention && attention.length > 0 ? inArray(table.id, attention) : sql`false`;
    default:
      return undefined;
  }
}

/** Items dated in `year` (four digits, already checked by the filter bar). */
export function yearWhere(year: string | undefined, shownDate: SQL): SQL | undefined {
  return year ? sql`extract(year from ${shownDate}) = ${Number(year)}` : undefined;
}

/** Items whose `column` equals the chosen value, when one is chosen. */
export function equalsWhere(value: string | undefined, column: SQL): SQL | undefined {
  return value ? sql`${column} = ${value}` : undefined;
}

/** The order for a Content list's sort: newest (the usual) or oldest by `date`, or A to Z by `title`; the id keeps pages steady. */
export function contentOrder(sort: string | undefined, by: { date: SQL; title: SQL; id: PgColumn }): SQL[] {
  switch (sort) {
    case "oldest":
      return [asc(by.date), asc(by.id)];
    case "title":
      return [asc(sql`lower(${by.title})`), asc(by.id)];
    default:
      return [desc(by.date), desc(by.id)];
  }
}
