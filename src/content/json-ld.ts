/** JSON-LD for a script element: `<` escaped, so no text in it can close the element. */
export function jsonLdScript(data: unknown) {
  return JSON.stringify(data).replaceAll("<", "\\u003c");
}
