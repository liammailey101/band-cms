import { sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Db } from "./client";

/** Which page of a list to show, and how many rows go on a page. */
export type PageRequest = { page: number; size: number };

/** One page of a list, worked out from its total. `first`/`last` count from 1 ("Showing 26-50"); both are 0 when the list is empty. */
export type PageSlice = { page: number; size: number; pageCount: number; offset: number; first: number; last: number };

/** One page of a list's rows, with what a pager needs to show where it is. */
export type Paged<T> = PageSlice & { items: T[]; total: number };

/** The page `request` asks for, kept inside the list: a page past the end is the last page, a nonsense one is page 1. */
export function pageSlice(total: number, request: PageRequest): PageSlice {
  const size = Math.max(1, Math.floor(request.size));
  const pageCount = Math.max(1, Math.ceil(total / size));
  const asked = Number.isFinite(request.page) ? Math.floor(request.page) : 1;
  const page = Math.min(Math.max(1, asked), pageCount);
  const offset = (page - 1) * size;
  return { page, size, pageCount, offset, first: total === 0 ? 0 : offset + 1, last: Math.min(total, offset + size) };
}

/**
 * One page of a list, paged in the database: `count` gives the total, then `rows` fetches only that page's rows.
 * Without a `request` every row comes back as one page (for callers that need the whole list).
 */
export async function fetchPage<T>(
  request: PageRequest | undefined,
  count: () => Promise<number>,
  rows: (limit: number | undefined, offset: number) => Promise<T[]>,
): Promise<Paged<T>> {
  if (!request) {
    const items = await rows(undefined, 0);
    return { ...pageSlice(items.length, { page: 1, size: Math.max(1, items.length) }), items, total: items.length };
  }
  const total = await count();
  const slice = pageSlice(total, request);
  return { ...slice, items: await rows(slice.size, slice.offset), total };
}

/** The page numbers a pager links to: the first and last, and the pages next to the current one, with "gap" where pages are skipped. */
export function pageNumbersAround(current: number, pageCount: number): (number | "gap")[] {
  const shown = new Set([1, pageCount, current - 1, current, current + 1].filter((n) => n >= 1 && n <= pageCount));
  const sorted = [...shown].sort((a, b) => a - b);
  const out: (number | "gap")[] = [];
  for (const n of sorted) {
    const previous = out.at(-1);
    if (typeof previous === "number" && n - previous === 2) out.push(previous + 1);
    else if (typeof previous === "number" && n - previous > 2) out.push("gap");
    out.push(n);
  }
  return out;
}

/** `query` cut to one page, or left whole when there is no `limit`. Build the query with `.$dynamic()`. */
export function limited<Q extends { limit(n: number): { offset(n: number): unknown } }>(query: Q, limit: number | undefined, offset: number): Q {
  return limit === undefined ? query : (query.limit(limit).offset(offset) as Q);
}

/** How many rows of `table` match `where`. */
export async function countRows(db: Db, table: PgTable, where: SQL | undefined) {
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(table).where(where);
  return total;
}
