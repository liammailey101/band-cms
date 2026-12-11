/** A tag as stored: trimmed, inner spaces collapsed, lower case. News posts, list filters and tagged Detail layouts all compare tags this way. */
export function normaliseTag(text: string) {
  return text.trim().replace(/\s+/g, " ").toLowerCase();
}
