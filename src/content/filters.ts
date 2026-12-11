import { arrayOverlaps, arrayContains, not, type Column } from "drizzle-orm";

/** The where-clause for a list Component's tag filter (src/components/list-filter.ts): items whose tags include it, or every item. */
export function withTag(tags: Column, tag: string | undefined) {
  return tag ? arrayContains(tags, [tag]) : undefined;
}

/** The where-clause for a list's "leave out" filter: items with none of these tags, or every item. */
export function withoutTags(tags: Column, leftOut: readonly string[]) {
  return leftOut.length > 0 ? not(arrayOverlaps(tags, [...leftOut])) : undefined;
}
