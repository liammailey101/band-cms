import { detailPatternFor } from "../components/detail-links";
import { siteAddress } from "../admin/paths";
import { fillUrlPattern } from "../content/url-pattern";
import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { platformDomain } from "../routing/platform-domain";
import { loadDetailLayouts } from "./load-page";
import { detailRoutesOf } from "./resolve-path";

/** An item of Content, as far as its address cares. Undated kinds (Songs) have no `date`. */
export type AddressableItem = { contentType: ContentType; slug: string; date?: Date; tags?: readonly string[] };

/**
 * The public address of an item on a chosen Site, through that Site's Detail
 * layouts, the same way Site search links its results
 * (src/components/detail-links.ts); null if the Site has no live Detail
 * layout for it. `origin` gives the scheme and port, such as the admin's
 * own origin; the host is the Site's free platform address.
 */
export async function itemAddressOnSite(
  db: Db,
  site: { id: string; subdomain: string },
  item: AddressableItem,
  origin: string,
): Promise<string | null> {
  const routes = detailRoutesOf(await loadDetailLayouts(db, site.id));
  const pattern = detailPatternFor(routes, item.contentType, item.tags ?? []);
  if (!pattern) return null;
  return new URL(fillUrlPattern(pattern, item), siteAddress(origin, site.subdomain, platformDomain())).toString();
}
