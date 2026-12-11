import type { ContentType } from "../db/schema";
import type { ComponentContext } from "./definition";

/**
 * The URL pattern an item shows at on this Site: its first tag that has a
 * Detail layout of its own (a section, such as live reviews), else its Content
 * type's main Detail layout; undefined if neither exists.
 */
export function detailPatternFor(
  context: Pick<ComponentContext, "detailPatterns" | "taggedDetailPatterns">,
  contentType: ContentType,
  tags: readonly string[] = [],
): string | undefined {
  const tagged = context.taggedDetailPatterns?.find((t) => t.contentType === contentType && tags.includes(t.tag));
  return tagged?.pattern ?? context.detailPatterns[contentType];
}
