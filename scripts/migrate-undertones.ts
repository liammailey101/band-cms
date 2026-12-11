import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import pg from "pg";
import { createDb } from "../src/db/client";
import { sites } from "../src/db/schema";
import { mediaStorage } from "../src/media/storage";
import { loadMigration } from "../src/undertones/load";
import { planMigration } from "../src/undertones/plan";
import { readUndertones } from "../src/undertones/source";

/**
 * The Undertones migration (issue #34), for the Band CMS team: copies the old
 * Undertones site's Content and media into the Artist of a Band CMS Site.
 * Reads the old database in a read-only transaction and never writes to it.
 * Safe to run again: it adds only what is missing. Club members are not copied.
 *
 *   npm run migrate:undertones -- --source-env <old site's .env> --media-dir <old site's media folder> [--site undertones] [--dry-run]
 *
 * The old database's address is read from DATABASE_URL in --source-env and
 * is never printed. Band CMS's own DATABASE_URL and MEDIA_DIR say where to write.
 */

const { values } = parseArgs({
  options: {
    "source-env": { type: "string" },
    "media-dir": { type: "string" },
    site: { type: "string", default: "undertones" },
    "dry-run": { type: "boolean", default: false },
  },
});
const sourceEnv = values["source-env"];
const mediaDir = values["media-dir"];
if (!sourceEnv || !mediaDir) throw new Error("Usage: npm run migrate:undertones -- --source-env <path> --media-dir <path> [--site <address>] [--dry-run]");

const sourceUrl = /^DATABASE_URL=(.*)$/m.exec(await readFile(sourceEnv, "utf8"))?.[1]?.trim().replace(/^["']|["']$/g, "");
if (!sourceUrl) throw new Error(`No DATABASE_URL in ${sourceEnv}`);
const targetUrl = process.env.DATABASE_URL;
if (!targetUrl) throw new Error("DATABASE_URL is not set");

const db = createDb(targetUrl);
try {
  const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.subdomain, values.site!));
  if (!site) throw new Error(`No Site with the address ${values.site}`);

  const source = new pg.Client({ connectionString: sourceUrl });
  await source.connect();
  const snapshot = await readUndertones(source).finally(() => source.end());
  const plan = planMigration(site.artistId, snapshot);
  console.log(
    "Read from Undertones: %d media, %d news posts, %d gigs, %d releases, %d songs, %d photo galleries, %d video galleries",
    plan.media.length,
    plan.news.length,
    plan.gigs.length,
    plan.releases.length,
    plan.songs.length,
    plan.photoGalleries.length,
    plan.videoGalleries.length,
  );

  if (!values["dry-run"]) {
    const root = path.resolve(mediaDir);
    const readMediaFile = async (filename: string) => {
      const file = path.resolve(root, filename);
      if (path.dirname(file) !== root) return null;
      try {
        return new Uint8Array(await readFile(file));
      } catch {
        return null;
      }
    };
    const result = await loadMigration(db, site.artistId, plan, { storage: mediaStorage(), readMediaFile });
    console.log("\nAdded:          %o", result.added);
    console.log("Already there:  %o", result.alreadyThere);
    console.log("Links filled in on News posts already there: %d", result.addressesFilledIn);
    if (result.addressesNotFilledIn.length) console.log("Links left out, as the words were changed since: %s", result.addressesNotFilledIn.join(", "));
    console.log("Filled in on items already there: %o", result.filledIn);
    console.log("\nFailed (%d):", result.failed.length);
    for (const f of result.failed) console.log("  - %s %d (%s): %s", f.kind, f.sourceId, f.name, f.reason);
  }

  console.log("\nNot carried over (%d):", plan.notCarried.length);
  for (const line of plan.notCarried) console.log("  - %s", line);
} finally {
  await db.$client.end();
}
