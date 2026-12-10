/** "  /news/archive/ " → "news/archive": a typed address without spaces or slashes at either end. */
export function trimSlashes(text: string) {
  return text.trim().replace(/^\/+|\/+$/g, "");
}
