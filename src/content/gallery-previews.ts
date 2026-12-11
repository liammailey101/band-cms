/** How many small previews a gallery list can show under a gallery's cover: the items after its first. */
export const MAX_GALLERY_PREVIEWS = 3;

/** The jsonpath for a gallery's first item and the previews after it, or (with `from` 1) the previews alone. */
export function previewsPath(from: 0 | 1, field = "") {
  return `$[${from} to ${MAX_GALLERY_PREVIEWS}]${field}`;
}
