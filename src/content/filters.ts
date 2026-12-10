import { arrayContains, type Column } from "drizzle-orm";

/** The where-clause for a list Component's tag filter (src/components/list-filter.ts): items whose tags include it, or every item. */
export function withTag(tags: Column, tag: string | undefined) {
  return tag ? arrayContains(tags, [tag]) : undefined;
}
