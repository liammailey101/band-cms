import { and, asc, desc, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { approvals, type ContentType } from "../db/schema";
import { containing } from "../db/like";

/**
 * The SQL behind a Content list's filter bar: its status, search, year and sort, read as the
 * Staff see each item (its Draft where it has one). Each returns undefined when not in use,
 * so the conditions go straight into `and(...)`.
 */

type ContentColumns = { id: PgColumn; publishedAt: PgColumn; draft: PgColumn };

/**
 * Items at a status: live (with no unpublished changes), draft (never published), changed (live with
 * unpublished changes), waiting (for Approval) or, for News with `now`, scheduled (to go live later).
 */
export function contentStatusWhere(table: ContentColumns, contentType: ContentType, status: string | undefined, now?: Date): SQL | undefined {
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
    default:
      return undefined;
  }
}

/** Items where any of `shown` contains the search, ignoring case. */
export function searchWhere(search: string | undefined, ...shown: SQL[]): SQL | undefined {
  if (!search) return undefined;
  return or(...shown.map((text) => sql`${text} ilike ${containing(search)}`));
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
