import { createHash } from "node:crypto";
import type { Db } from "../db/client";
import { siteStylesheet } from "../themes/stylesheet";
import { loadSiteTheme } from "../themes/themes";

/** Where a Site's live stylesheet is served (#149): on the Site's own host. */
export const SITE_STYLESHEET_PATH = "/_site.css";

/**
 * The Site's live stylesheet (Component CSS, the published Theme and its custom CSS) and a hash of it.
 * Pages link to it by its hash, so the address changes whenever the CSS does (a new Theme version or
 * a new release of the app), and browsers can keep it for a year.
 */
export async function liveSiteStylesheet(db: Db, siteId: string) {
  return hashedStylesheet(await loadSiteTheme(db, siteId));
}

/** The stylesheet of a Theme already loaded, with its hash. */
export function hashedStylesheet(theme: Parameters<typeof siteStylesheet>[0]) {
  const css = siteStylesheet(theme);
  return { css, hash: createHash("sha256").update(css).digest("hex").slice(0, 16) };
}

export const siteStylesheetHref = (hash: string) => `${SITE_STYLESHEET_PATH}?h=${hash}`;
