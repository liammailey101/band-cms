import { WorkspaceError } from "../admin/workspace-error";
import { trimSlashes } from "../routing/paths";
import type { ContentType } from "../db/schema";
import { siteDateParts } from "./dates";

/**
 * A Detail layout's URL pattern: where a Site shows each item of one Content
 * type, such as "/news/{slug}" or "/news/{year}/{month}/{slug}". Fixed
 * segments are like Page addresses; `{slug}` is the item's URL name, and
 * `{year}` and `{month}` its date in UK time, so old addresses can be kept.
 */

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PLACEHOLDERS = ["{slug}", "{year}", "{month}"] as const;

export type PatternMatch = { slug: string; year?: string; month?: string };

/** Content types whose items have no date, so their patterns can't use `{year}` or `{month}`. */
const UNDATED: readonly ContentType[] = ["song"];

/** A typed pattern for a Content type's items made tidy ("news/{slug}/" → "/news/{slug}"), or refused on the field `field`. */
export function parseUrlPattern(input: string, { contentType, field = "slug" }: { contentType?: ContentType; field?: string } = {}): string {
  const parts = trimSlashes(input.trim()).toLowerCase().split("/");
  const valid =
    parts.every((p) => SEGMENT.test(p) || (PLACEHOLDERS as readonly string[]).includes(p)) &&
    parts.filter((p) => p === "{slug}").length === 1 &&
    parts.filter((p) => p === "{year}").length <= 1 &&
    parts.filter((p) => p === "{month}").length <= 1 &&
    // A month alone would make addresses that don't say which year.
    (!parts.includes("{month}") || parts.includes("{year}")) &&
    !(contentType && UNDATED.includes(contentType) && parts.includes("{year}"));
  const pattern = "/" + parts.join("/");
  if (!valid || pattern.length > 200) throw new WorkspaceError("pattern-invalid", field);
  return pattern;
}

/** The placeholders a path fills in, if it fits the pattern. */
export function matchUrlPattern(pattern: string, path: string): PatternMatch | null {
  const want = trimSlashes(pattern).split("/");
  const got = trimSlashes(path).split("/");
  if (want.length !== got.length) return null;
  const found: Record<string, string> = {};
  for (let i = 0; i < want.length; i++) {
    const segment = got[i];
    if (want[i] === "{slug}") {
      if (!SEGMENT.test(segment)) return null;
      found.slug = segment;
    } else if (want[i] === "{year}") {
      if (!/^\d{4}$/.test(segment)) return null;
      found.year = segment;
    } else if (want[i] === "{month}") {
      if (!/^\d{2}$/.test(segment)) return null;
      found.month = segment;
    } else if (want[i] !== segment) {
      return null;
    }
  }
  return found as PatternMatch;
}

/** Whether an item dated `date` belongs at the address that matched (its year and month, when the pattern has them). */
export function matchFitsDate(match: PatternMatch, date: Date) {
  const { year, month } = siteDateParts(date);
  return (!match.year || match.year === year) && (!match.month || match.month === month);
}

/** The address of one item under the pattern. An undated item (a Song) has no `date`: its patterns never use one. */
export function fillUrlPattern(pattern: string, item: { slug: string; date?: Date }) {
  const filled = pattern.replace("{slug}", item.slug);
  if (!item.date) return filled;
  const { year, month } = siteDateParts(item.date);
  return filled.replace("{year}", year).replace("{month}", month);
}
