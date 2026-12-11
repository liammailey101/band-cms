import type { ContentType } from "../db/schema";
import type { ComponentContext } from "./definition";

/**
 * The URL pattern an item shows at on this Site: the Detail layout of one of
 * its tags (such as live reviews; if several of its tags have one, the first
 * by tag name), else its Content type's main Detail layout; undefined if
 * neither exists. Addresses resolve by this too, so each item has one.
 */
export function detailPatternFor(
  context: Pick<ComponentContext, "detailPatterns" | "taggedDetailPatterns">,
  contentType: ContentType,
  tags: readonly string[] = [],
): string | undefined {
  const tagged = context.taggedDetailPatterns?.find((t) => t.contentType === contentType && tags.includes(t.tag));
  return tagged?.pattern ?? context.detailPatterns[contentType];
}
