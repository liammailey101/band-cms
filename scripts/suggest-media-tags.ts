import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { sites } from "../src/db/schema";
import { claudeDescriber } from "../src/media/claude-describer";
import { mediaStorage } from "../src/media/storage";
import { suggestMediaTags } from "../src/media/tag-suggestions";

/**
 * Suggests tags (issue #124) for the untagged photos and videos of the Artist whose Site has the
 * given address, for someone to look over and apply in Media library → Tags → Suggested tags.
 * Nothing is tagged until then. With --look, Claude also looks at each photo (sign in first with
 * `ant auth login`, or set ANTHROPIC_API_KEY); photos looked at before are not sent again.
 * Safe to run again.
 *
 *   npm run media:suggest-tags -- [--site undertones] [--look]
 */

const { values } = parseArgs({ options: { site: { type: "string", default: "undertones" }, look: { type: "boolean", default: false } } });
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
try {
  const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.subdomain, values.site!));
  if (!site) throw new Error(`No Site with the address ${values.site}`);
  const result = await suggestMediaTags(db, site.artistId, { storage: mediaStorage(), describer: values.look ? claudeDescriber() : undefined });
  console.log("Suggested tags for %d items; looked at %d photos.", result.suggested, result.looked);
} finally {
  await db.$client.end();
}
