import { eq, getTableColumns } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, sites } from "../db/schema";

/**
 * Find the Site a request is for, from the request's host name.
 * Returns null when no Site answers at that host.
 */
export async function resolveSiteByHost(db: Db, host: string, platformDomain: string) {
  const subdomain = platformSubdomain(host, platformDomain);
  if (!subdomain) return null;
  const [site] = await db
    .select({ ...getTableColumns(sites), workspaceId: artists.workspaceId, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(eq(sites.subdomain, subdomain));
  return site ?? null;
}

/** "undertones.bandcms.com" → "undertones"; null for any other kind of host. */
export function platformSubdomain(host: string, platformDomain: string): string | null {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  const suffix = `.${platformDomain.toLowerCase()}`;
  if (!hostname.endsWith(suffix)) return null;
  const label = hostname.slice(0, -suffix.length);
  return label && !label.includes(".") ? label : null;
}
