/** `text` for an ILIKE pattern, with its own %, _ and \ matched literally. */
export function escapeLike(text: string) {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** An ILIKE pattern matching `text` anywhere. */
export function containing(text: string) {
  return `%${escapeLike(text)}%`;
}
