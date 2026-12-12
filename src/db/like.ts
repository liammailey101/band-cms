import { or, sql, type Column, type SQL } from "drizzle-orm";

/** `text` for an ILIKE pattern, with its own %, _ and \ matched literally. */
export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** An ILIKE pattern matching `text` anywhere. */
export function containing(text: string) {
  return `%${escapeLike(text)}%`;
}

/** Rows where any of `shown` contains `search`, ignoring case; undefined (no condition) without a search. */
export function searchWhere(search: string | undefined, ...shown: (SQL | Column)[]): SQL | undefined {
  if (!search) return undefined;
  return or(...shown.map((text) => sql`${text} ilike ${containing(search)}`));
}
