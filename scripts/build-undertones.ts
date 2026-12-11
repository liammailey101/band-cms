import { parseArgs } from "node:util";
import { and, asc, eq } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { artists, sites, staff } from "../src/db/schema";
import { mediaStorage } from "../src/media/storage";
import { buildUndertonesSite } from "../src/undertones/build-site";

/**
 * Builds the Undertones Site's design (issue #85) for the Band CMS team: its
 * Theme, Site frame, logo and banner images, acting as the Workspace's first
 * owner. Run it after the migration; safe to run again.
 *
 *   npm run build:undertones -- [--site undertones]
 */

const { values } = parseArgs({ options: { site: { type: "string", default: "undertones" } } });
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
try {
  const [site] = await db
    .select({ id: sites.id, workspaceId: artists.workspaceId })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .where(eq(sites.subdomain, values.site!));
  if (!site) throw new Error(`No Site with the address ${values.site}`);
  const [owner] = await db
    .select({ id: staff.id })
    .from(staff)
    .where(and(eq(staff.workspaceId, site.workspaceId), eq(staff.isOwner, true)))
    .orderBy(asc(staff.createdAt))
    .limit(1);
  if (!owner) throw new Error("The Site's Workspace has no owner");
  const report = await buildUndertonesSite(db, { id: owner.id, workspaceId: site.workspaceId, isOwner: true }, site.id, { storage: mediaStorage() });
  console.log(report.changed.length ? "Changed: %s" : "Already built: nothing changed", report.changed.join(", "));
} finally {
  await db.$client.end();
}
