import { once } from "node:events";
import { Readable } from "node:stream";
import { ZipArchive } from "archiver";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { artistProfiles, artists, gigs, lineupMembers, media, newsPosts, photoGalleries, pressQuotes, releases, sites, videoGalleries } from "../db/schema";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import type { Actor } from "./permissions";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";

/**
 * Full Artist export: everything an Artist takes with it when it leaves its
 * management company. A ZIP archive of every Content type as JSON plus the
 * original of every media file, streamed as it is written so a large Artist
 * neither waits for the whole archive nor holds it in memory. Workspace owners only.
 */

/** Bumped when the archive's layout changes, so an importer can tell versions apart. */
const FORMAT = 1;

type Options = { storage?: MediaStorage };

/** Our own bookkeeping, meaningless outside this Workspace: left out of the export. */
const INTERNAL = new Set(["artistId", "createdBy", "uploadedBy"]);

function withoutInternal<Row extends Record<string, unknown>>(row: Row) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => !INTERNAL.has(key)));
}

const asJson = (value: unknown) => JSON.stringify(value, null, 2) + "\n";

/** A file name that unpacks on every system: no path separators or characters Windows refuses. */
function safeName(name: string) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/^\.+/, "") || "file";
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
content/*.json         Every Content type: news posts, gigs, releases, photo and video galleries,
                       the profile, the Line-up and press quotes. Drafts not yet live are in each
                       item's "draft" field. Media is referred to by id.
media.json             Every media file's details (title, alt text, size), with "file": where its
                       bytes are in this archive.
media/<id>/<name>      The original of every media file, as uploaded.
`;

/** Resolves once the archive has written the named entry (earlier entries fire "entry" too). */
async function entryWritten(archive: ZipArchive, name: string) {
  for (;;) {
    const [entry] = (await once(archive, "entry")) as [{ name: string }];
    if (entry.name === name) return;
  }
}

/** The Artist's whole export, ready to stream as a .zip download. */
export async function exportArtist(db: Db, actor: Actor, artistId: string, options: Options = {}) {
  if (!isUuid(artistId)) throw new WorkspaceError("artist-not-found");
  const [artist] = await db
    .select({ id: artists.id, name: artists.name, createdAt: artists.createdAt })
    .from(artists)
    .where(and(eq(artists.id, artistId), eq(artists.workspaceId, actor.workspaceId)));
  if (!artist) throw new WorkspaceError("artist-not-found");
  if (!actor.isOwner) throw new WorkspaceError("not-permitted");

  const [artistSites, news, gigRows, releaseRows, photoRows, videoRows, [profile], lineup, press, mediaRows] = await Promise.all([
    db.select({ name: sites.name, subdomain: sites.subdomain }).from(sites).where(eq(sites.artistId, artist.id)).orderBy(asc(sites.name)),
    db.select().from(newsPosts).where(eq(newsPosts.artistId, artist.id)).orderBy(asc(newsPosts.createdAt)),
    db.select().from(gigs).where(eq(gigs.artistId, artist.id)).orderBy(asc(gigs.date)),
    db.select().from(releases).where(eq(releases.artistId, artist.id)).orderBy(asc(releases.releaseDate)),
    db.select().from(photoGalleries).where(eq(photoGalleries.artistId, artist.id)).orderBy(asc(photoGalleries.date)),
    db.select().from(videoGalleries).where(eq(videoGalleries.artistId, artist.id)).orderBy(asc(videoGalleries.date)),
    db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artist.id)),
    db.select().from(lineupMembers).where(eq(lineupMembers.artistId, artist.id)).orderBy(asc(lineupMembers.position)),
    db.select().from(pressQuotes).where(eq(pressQuotes.artistId, artist.id)).orderBy(asc(pressQuotes.createdAt)),
    db.select().from(media).where(eq(media.artistId, artist.id)).orderBy(asc(media.createdAt)),
  ]);
  const files = mediaRows.map((item) => ({ ...withoutInternal(item), file: `media/${item.id}/${safeName(item.filename)}` }));

  const archive = new ZipArchive({ zlib: { level: 6 } });
  archive.append(README, { name: "README.txt" });
  archive.append(asJson({ format: FORMAT, name: artist.name, createdAt: artist.createdAt, exportedAt: new Date(), sites: artistSites }), { name: "artist.json" });
  const content: [string, unknown][] = [
    ["news-posts", news.map(withoutInternal)],
    ["gigs", gigRows.map(withoutInternal)],
    ["releases", releaseRows.map(withoutInternal)],
    ["photo-galleries", photoRows.map(withoutInternal)],
    ["video-galleries", videoRows.map(withoutInternal)],
    ["profile", profile ? withoutInternal(profile) : null],
    ["line-up", lineup.map(withoutInternal)],
    ["press-quotes", press.map(withoutInternal)],
  ];
  for (const [name, rows] of content) archive.append(asJson(rows), { name: `content/${name}.json` });
  archive.append(asJson(files), { name: "media.json" });

  const storage = options.storage ?? mediaStorage();
  const logFields = { artistId: artist.id, staffId: actor.id, mediaFiles: mediaRows.length };
  // Media goes in one file at a time: the next is read only once the archive has taken the last,
  // and the archive takes it only as fast as the download reads, so memory holds one file at most.
  void (async () => {
    let missing = 0;
    for (const item of mediaRows) {
      const bytes = await storage.get(mediaKeys.original(artist.id, item.id));
      if (!bytes) {
        missing += 1;
        log.warn("artist.export.file_missing", { artistId: artist.id, mediaId: item.id });
        continue;
      }
      // Already compressed (images, video): stored as they are.
      const name = `media/${item.id}/${safeName(item.filename)}`;
      const written = entryWritten(archive, name);
      archive.append(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), { name, store: true });
      await written;
    }
    await archive.finalize();
    log.info("artist.exported", { ...logFields, missingFiles: missing, bytes: archive.pointer() });
  })().catch((error) => {
    log.error("artist.export.failed", error, logFields);
    archive.abort();
    archive.destroy(error instanceof Error ? error : new Error(String(error)));
  });

  return {
    filename: `${slugOf(artist.name)}-export-${new Date().toISOString().slice(0, 10)}.zip`,
    stream: Readable.toWeb(archive) as ReadableStream<Uint8Array>,
  };
}
