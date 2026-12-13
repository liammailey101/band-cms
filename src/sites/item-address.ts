import { detailPatternFor } from "../components/detail-links";
import { siteAddress } from "../admin/paths";
import { middayOf } from "../content/dates";
import { fillUrlPattern } from "../content/url-pattern";
import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { platformDomain } from "../routing/platform-domain";
import { loadDetailLayouts } from "./load-page";
import { detailRoutesOf } from "./resolve-path";

/**
 * An item of Content, as far as its address cares: `date` is a moment (a News
 * post) or a day such as "2026-06-01" (a Gig); undated kinds (Songs) have none.
 */
export type AddressableItem = { contentType: ContentType; slug: string; date?: Date | string; tags?: readonly string[] };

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
  // A day counts from its midday, as Site search does, so no time zone moves it to another month.
  const date = typeof item.date === "string" ? middayOf(item.date) : item.date;
  return new URL(fillUrlPattern(pattern, { slug: item.slug, date }), siteAddress(origin, site.subdomain, platformDomain())).toString();
}
