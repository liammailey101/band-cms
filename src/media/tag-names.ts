/**
 * Media tag names, and how a new name compares with an Artist's tags. Pure, so the tag input in the
 * browser asks the same "Use that instead?" question the server checks.
 */

/** The longest a tag may be. */
export const MAX_TAG_LENGTH = 50;

/** How a tag is stored: lower case, single spaces, no spaces at the ends. */
export function normaliseTag(name: string) {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/** Kinds of media that need at least one tag. */
export function needsTags(kind: string) {
  return kind === "image" || kind === "video";
}

/** Whether a name has something to find it by: a letter or a number. */
export function hasLetterOrNumber(name: string) {
  return /[\p{L}\p{N}]/u.test(name);
}

/** A tag with case, spaces and punctuation taken away: tags with the same key are one tag. */
export function tagKey(name: string) {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** How many single-letter changes turn `a` into `b`. */
function editDistance(a: string, b: string) {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = current;
  }
  return previous[b.length];
}

/** Whether two different keys are near enough to ask about: a typo or two, a plural, "&" for "and", or one inside the other. */
function isClose(name: string, tag: string) {
  const a = tagKey(name);
  const b = tagKey(tag);
  const shorter = Math.min(a.length, b.length);
  // Longer words may differ by more before they look like a different word.
  // Numbers one digit apart ("1978", "1979") are different things, not typos.
  const typos = /^\d+$/.test(a) && /^\d+$/.test(b) ? 0 : shorter >= 8 ? 2 : shorter >= 4 ? 1 : 0;
  if (editDistance(a, b) <= typos) return true;
  const plural = (one: string, other: string) => other === `${one}s` || other === `${one}es` || (one.endsWith("y") && other === `${one.slice(0, -1)}ies`);
  if (plural(a, b) || plural(b, a)) return true;
  const withAnd = (text: string) => tagKey(text.replace(/&/g, " and "));
  if (withAnd(name) === withAnd(tag)) return true;
  return shorter >= 4 && (a.includes(b) || b.includes(a));
}

/** How a typed name compares with existing tags. */
export type TagMatch = { kind: "same" | "close"; tag: string } | null;

/** The existing tag a name is (the same apart from case, spaces and punctuation), or is close to; null when it is new. */
export function matchTag(name: string, existing: readonly string[]): TagMatch {
  const key = tagKey(name);
  const same = existing.find((tag) => tagKey(tag) === key);
  if (same !== undefined) return { kind: "same", tag: same };
  // The nearest of the close tags, so "live shot" offers "live shots" before "live".
  const close = existing.filter((tag) => isClose(name, tag)).sort((a, b) => editDistance(key, tagKey(a)) - editDistance(key, tagKey(b)));
  return close.length === 0 ? null : { kind: "close", tag: close[0] };
}

/** After a "close to an existing tag" refusal, the typed name and the tag it is close to, from the refusal's detail. */
export function similarTagOf(query: { error?: string; detail?: string }) {
  if (query.error !== "tag-similar") return null;
  try {
    const [name, tag] = JSON.parse(query.detail ?? "") as unknown[];
    return typeof name === "string" && typeof tag === "string" ? { name, tag } : null;
  } catch {
    return null;
  }
}
