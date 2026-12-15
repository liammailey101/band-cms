import type { InspirationTag } from "../db/schema";

/** What the Designer can say they like about an inspiration image or site, in the order forms show them. */
export const INSPIRATION_TAGS: readonly { id: InspirationTag; label: string }[] = [
  { id: "colours", label: "Colours" },
  { id: "mood", label: "Mood" },
  { id: "type", label: "Type" },
  { id: "layout", label: "Layout" },
  { id: "photo-style", label: "Photo style" },
];

export const isInspirationTag = (value: string): value is InspirationTag => INSPIRATION_TAGS.some((t) => t.id === value);

/** Tags as a list of words, in form order: "Colours, Mood". */
export function tagWords(tags: readonly InspirationTag[]) {
  return INSPIRATION_TAGS.filter((t) => tags.includes(t.id))
    .map((t) => t.label)
    .join(", ");
}
