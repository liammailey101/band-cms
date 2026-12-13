import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { artistProfiles, artists, gigs, lineupMembers, media, newsPosts, photoGalleries, pressQuotes, releases, sites, songs, videoGalleries } from "../db/schema";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import type { Actor } from "./permissions";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";
import { zipStream, type ZipEntry } from "./zip";

/**
 * Full Artist export: everything an Artist takes with it when it leaves its
 * management company. A ZIP archive of every Content type as JSON plus the
 * original of every media file, streamed as it is written (src/admin/zip.ts)
 * so a large Artist neither waits for the whole archive nor holds it in memory. Workspace owners only.
 */

/** Bumped when the archive's layout changes, so an importer can tell versions apart. */
const FORMAT = 1;

type Options = { storage?: MediaStorage };

/** Our own bookkeeping, meaningless outside this Workspace: left out of the export. */
const INTERNAL = new Set(["artistId", "createdBy", "uploadedBy", "webCopy"]);

function withoutInternal<Row extends Record<string, unknown>>(row: Row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !INTERNAL.has(key)));
}

const asJson = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/** A file name that unpacks on every system: no path separators, nothing Windows refuses (characters, reserved names, trailing dots or spaces). */
function safeName(name: string) {
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^\.+/, "").replace(/[. ]+$/, "") || "file";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(clean) ? `_${clean}` : clean;
}

function slugOf(name: string) {
  return (
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "artist"
  );
}

const README = `This archive holds an Artist's Content, exported from Band CMS.

artist.json            The Artist and its Sites.
content/*.json         Every Content type: news posts, gigs, releases, photo and video galleries, songs,
                       the profile, the Line-up and press quotes. Drafts not yet live are in each
                       item's "draft" field. Media is referred to by id: a release track's
                       "audio" names the audio file that plays it ("media") and whether that is
                       the whole track or a clip ("part").
media.json             Every media file's details (title, alt text, size), with "file": where its
                       bytes are in this archive.
media/<id>/<name>      The original of every media file, as uploaded.
missing-files.json     Only if some media files could not be found when the archive was made.
`;

/** The Artist's whole export, ready to stream as a .zip download. */
export async function exportArtist(db: Db, actor: Actor, artistId: string, options: Options = {}) {
  if (!isUuid(artistId)) throw new WorkspaceError("artist-not-found");
  const [artist] = await db
    .select({ id: artists.id, name: artists.name, createdAt: artists.createdAt })
    .from(artists)
    .where(and(eq(artists.id, artistId), eq(artists.workspaceId, actor.workspaceId)));
  if (!artist) throw new WorkspaceError("artist-not-found");
  if (!actor.isOwner) throw new WorkspaceError("not-permitted");

  const [artistSites, news, gigRows, releaseRows, photoRows, videoRows, songRows, [profile], lineup, press, mediaRows] = await Promise.all([
    db.select({ name: sites.name, subdomain: sites.subdomain }).from(sites).where(eq(sites.artistId, artist.id)).orderBy(asc(sites.name)),
    db.select().from(newsPosts).where(eq(newsPosts.artistId, artist.id)).orderBy(asc(newsPosts.createdAt)),
    db.select().from(gigs).where(eq(gigs.artistId, artist.id)).orderBy(asc(gigs.date)),
    db.select().from(releases).where(eq(releases.artistId, artist.id)).orderBy(asc(releases.releaseDate)),
    db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artist.id)).orderBy(asc(photoGalleries.date)),
    db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artist.id)).orderBy(asc(videoGalleries.date)),
    db.select().from(songs).where(eq(songs.artistId, artist.id)).orderBy(asc(songs.title)),
    db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artist.id)),
    db.select().from(lineupMembers).where(eq(lineupMembers.artistId, artist.id)).orderBy(asc(lineupMembers.position)),
    db.select().from(pressQuotes).where(eq(pressQuotes.artistId, artist.id)).orderBy(asc(pressQuotes.createdAt)),
    db.select().from(media).where(eq(media.artistId, artist.id)).orderBy(asc(media.createdAt)),
  ]);
  const files = mediaRows.map((item) => ({ ...withoutInternal(item), id: item.id, file: `media/${item.id}/${safeName(item.filename)}` }));
  const content: [string, unknown][] = [
    ["news-posts", news.map(withoutInternal)],
    ["gigs", gigRows.map(withoutInternal)],
    ["releases", releaseRows.map(withoutInternal)],
    ["photo-galleries", photoRows.map(withoutInternal)],
    ["video-galleries", videoRows.map(withoutInternal)],
    ["songs", songRows.map(withoutInternal)],
    ["profile", profile ? withoutInternal(profile) : null],
    ["line-up", lineup.map(withoutInternal)],
    ["press-quotes", press.map(withoutInternal)],
  ];

  const storage = options.storage ?? mediaStorage();
  const logFields = { artistId: artist.id, staffId: actor.id, mediaFiles: mediaRows.length };
  const started = Date.now();
  const text = (name: string, value: string): ZipEntry => ({ name, bytes: Buffer.from(value, "utf8") });

  // Pulled by the download: each media file is read only when the reader has taken the one before.
  async function* entries(): AsyncGenerator<ZipEntry> {
    let filesWritten = 0;
    const missing: string[] = [];
    let current: string | null = null;
    let done = false;
    try {
      yield text("README.txt", README);
      yield text("artist.json", asJson({ format: FORMAT, name: artist.name, createdAt: artist.createdAt, exportedAt: new Date(), sites: artistSites }));
      for (const [name, rows] of content) yield text(`content/${name}.json`, asJson(rows));
      yield text("media.json", asJson(files));
      for (const item of files) {
        current = item.id;
        const bytes = await storage.get(mediaKeys.original(artist.id, item.id));
        if (!bytes) {
          missing.push(item.id);
          log.warn("artist.export.file_missing", { artistId: artist.id, mediaId: item.id });
          continue;
        }
        yield { name: item.file, bytes };
        filesWritten += 1;
      }
      if (missing.length > 0) yield text("missing-files.json", asJson({ note: "These media files were listed but not found in storage, so they are not in this archive.", ids: missing }));
      done = true;
      log.info("artist.exported", { ...logFields, missingFiles: missing.length, durationMs: Date.now() - started });
    } catch (error) {
      done = true;
      log.error("artist.export.failed", error, { ...logFields, filesWritten, mediaId: current, durationMs: Date.now() - started });
      throw error;
    } finally {
      // Cancelled part way: the download was closed, nothing went wrong here.
      if (!done) log.info("artist.export.stopped", { ...logFields, filesWritten, durationMs: Date.now() - started });
    }
  }

  return {
    filename: `${slugOf(artist.name)}-export-${new Date().toISOString().slice(0, 10)}.zip`,
    stream: zipStream(entries()),
  };
}
