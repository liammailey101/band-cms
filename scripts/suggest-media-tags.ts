import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { eq } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { sites } from "../src/db/schema";
import { claudeDescriber } from "../src/media/claude-describer";
import { describerFromLooks, handOutPhotos } from "../src/media/hand-describer";
import { mediaStorage } from "../src/media/storage";
import { LOOKING_INSTRUCTIONS, suggestMediaTags } from "../src/media/tag-suggestions";

/**
 * Suggests tags (issue #124) for the untagged photos and videos of the Artist whose Site has the
 * given address, for someone to look over and apply in Media library → Tags → Suggested tags.
 * Nothing is tagged until then. Safe to run again; photos looked at before are not looked at again.
 *
 * Looking at the photos, one of:
 *   --look              Claude looks over the API (`ant auth login`, or ANTHROPIC_API_KEY).
 *   --hand-out <dir>    writes each photo still to look at to <dir> as <media id>.webp, with
 *                       photos.json (known tags and what is known about each) and INSTRUCTIONS.md,
 *                       for someone (such as a Claude session) to look at and write a looks file:
 *                       { "<media id>": { "tags": [...], "altText": "..." }, ... }
 *   --looks <file>      takes that looks file back; photos not in it wait for a later run.
 *
 * Apply suggestions only after looking: an applied photo isn't looked at again.
 *
 *   npm run media:suggest-tags -- [--site undertones] [--look | --hand-out <dir> | --looks <file>]
 */

const { values } = parseArgs({
  options: {
    site: { type: "string", default: "undertones" },
    look: { type: "boolean", default: false },
    "hand-out": { type: "string" },
    looks: { type: "string" },
  },
});
if ([values.look, values["hand-out"], values.looks].filter(Boolean).length > 1) throw new Error("Choose one of --look, --hand-out and --looks");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
try {
  const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.subdomain, values.site!));
  if (!site) throw new Error(`No Site with the address ${values.site}`);
  const handOutDir = values["hand-out"];
  if (handOutDir) await mkdir(handOutDir, { recursive: true });
  const handOut = handOutDir ? handOutPhotos(handOutDir) : undefined;
  const describer = values.look ? claudeDescriber() : values.looks ? describerFromLooks(JSON.parse(await readFile(values.looks, "utf8"))) : handOut;
  const result = await suggestMediaTags(db, site.artistId, { storage: mediaStorage(), describer });
  console.log("Suggested tags for %d items; looked at %d photos.", result.suggested, result.looked);
  if (handOut && handOutDir) {
    const photos = handOut.handedOut();
    const knownTags = photos[0]?.knownTags ?? [];
    await writeFile(path.join(handOutDir, "photos.json"), JSON.stringify({ knownTags, photos: photos.map(({ mediaId, context }) => ({ mediaId, context })) }, null, 2));
    await writeFile(
      path.join(handOutDir, "INSTRUCTIONS.md"),
      `${LOOKING_INSTRUCTIONS}\n\nFor each photo in photos.json, look at <mediaId>.webp and add an entry to a looks file:\n{ "<mediaId>": { "tags": ["..."], "altText": "..." } }\nUse only tags from knownTags in photos.json; "context" is what is already known from where the photo is used. Then run: npm run media:suggest-tags -- --looks <looks file> (an absolute path: npm runs from the repo folder).\nDon't apply suggestions on the review screen until the photos are looked at: an applied photo isn't looked at again.\n`,
    );
    console.log("Handed out %d photos to %s.", handOut.handedOut().length, handOutDir);
  }
} finally {
  await db.$client.end();
}
