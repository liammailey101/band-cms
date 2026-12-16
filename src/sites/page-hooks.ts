import { contentType, type ContentType } from "../db/schema";

/**
 * What customer CSS can tell a Page by (docs/site-css.md, "Styling one Page
 * or section"): rendered as `data-page`, `data-section` and `data-item` on
 * the `bc-page` element around the whole Page, Site frame included, so
 * Theme tokens set there reach the header and footer too.
 */
export type PageHooks = {
  /** The address, such as "/tour-dates/reviews" (a page of a list: its Page's address; a Detail layout's preview: its URL pattern). */
  page: string;
  /** The address's first part, such as "tour-dates"; "" on the home Page. */
  section: string;
  /** On a Content item's page: its Content type, such as "news". */
  item: ContentType | null;
};

export function pageHooks(address: string, item: ContentType | null): PageHooks {
  const first = address.split("/").find(Boolean) ?? "";
  // A pattern that starts with a placeholder, such as "/{year}/{slug}", names no section.
  return { page: address, section: first.startsWith("{") ? "" : first, item };
}

/** The hooks as the attributes the `bc-page` element carries. */
export function pageHookAttributes(hooks: PageHooks) {
  return { "data-page": hooks.page, "data-section": hooks.section, ...(hooks.item ? { "data-item": hooks.item } : {}) };
}

/** The hooks as the Look screen's Edit the CSS page lists them for Designers, with an example each (docs/site-css.md describes them too). */
export const PAGE_HOOK_SELECTORS = [
  { selector: '[data-page="/tour-dates/reviews"]', description: "One Page, by its address (the home Page is \"/\"; a page of a list has its Page's address)" },
  { selector: '[data-section="tour-dates"]', description: "Every Page whose address starts with that part (\"\" on the home Page)" },
  { selector: '[data-item="news"]', description: `Every Content item's page of that type (${contentType.enumValues.join(", ")})` },
] as const;
