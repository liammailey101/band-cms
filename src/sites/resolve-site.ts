import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sites } from "../db/schema";

/**
 * Find the Site a request is for, from the request's host name.
 * Returns null when no Site answers at that host.
 */
export async function resolveSiteByHost(db: Db, host: string, platformDomain: string) {
  const subdomain = platformSubdomain(host, platformDomain);
  if (!subdomain) return null;
  const [site] = await db.select().from(sites).where(eq(sites.subdomain, subdomain));
  return site ?? null;
}

/** "undertones.bandcms.com" → "undertones"; null for any other kind of host. */
function platformSubdomain(host: string, platformDomain: string): string | null {
  const hostname = host.toLowerCase().replace(/:\d+$/, "");
  const suffix = `.${platformDomain.toLowerCase()}`;
  if (!hostname.endsWith(suffix)) return null;
  const label = hostname.slice(0, -suffix.length);
  return label && !label.includes(".") ? label : null;
}
