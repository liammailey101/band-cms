import sharp from "sharp";
import { createHash, randomUUID } from "node:crypto";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { ListFilter } from "../admin/lists/list-filter";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { artists, componentInstances, media, mediaKind, mediaUsage, newsPosts, pages, photoGalleries, releases, sites, songs, videoGalleries, artistProfiles, lineupMembers, type ContentType, type MediaKind } from "../db/schema";
import { accessToArtist, requireOnArtist, roleAllows, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { CHECKS } from "../admin/forms/rules";
import { checkFieldsAsync, need } from "../admin/forms/problems";
import { searchWhere } from "../db/like";
import { log } from "../observability/log";
import { storeImageVariants } from "./image-variants";
import { makeWebCopy, type AudioEncoder } from "./audio-copy";
import { WEB_COPY_FILE } from "./web-copy";
import { inspectUpload } from "./inspect";
import { checkMediaTags, setMediaTags, tagsOfMedia, type TagInput } from "./media-tags";
import { normaliseTag } from "./tag-names";
import { mediaKeys, mediaStorage, type MediaStorage } from "./storage";

/**
 * An Artist's media library (CONTEXT.md: Media). Editors and Designers of the
 * Artist, and Workspace owners, upload and tidy it. Images are stored as
 * resized WebP copies with their metadata (such as GPS) removed; only those
 * copies are ever served. Other files are kept and served as uploaded.
 */

type Options = { storage?: MediaStorage; audioEncoder?: AudioEncoder };
/** Upload and edit options: tags to give the item. Photos and videos need one when tags are given; programs that add media (such as the Undertones build) may leave them out. */
type TagOptions = { tags?: TagInput; altText?: string };
export type MediaItem = typeof media.$inferSelect;

/** Upload limits in bytes: images are resized, so a large one is wasted; videos may be long. */
export const MEDIA_SIZE_LIMITS: Record<MediaKind, number> = {
  image: 25 * 1024 * 1024,
  audio: 100 * 1024 * 1024,
  video: 250 * 1024 * 1024,
  file: 50 * 1024 * 1024,
};

/** Add a file to the Artist's media library. Its bytes decide what it is; its name only becomes its title. */
export async function uploadMedia(db: Db, actor: Actor, artistIdInput: string, file: File, options: Options & TagOptions = {}): Promise<MediaItem> {
  // Storage keys are lower case; a UUID in a URL may not be.
  const artistId = artistIdInput.toLowerCase();
  await requireOnArtist(db, actor, artistId, "use-media");
  const { bytes, inspected } = await readUpload(file);

  const storage = options.storage ?? mediaStorage();
  const filename = cleanFilename(file.name);
  const stored = await storeMediaFiles(storage, artistId, bytes, inspected, options.audioEncoder);
  try {
    const item = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(media)
        .values(newMediaRow(artistId, stored, filename, { altText: inspected.kind === "image" ? checkedAltText(options.altText, filename) : null, uploadedBy: actor.id }))
        .returning();
      if (options.tags) await setMediaTags(tx, artistId, row, options.tags);
      return row;
    });
    log.info("media.uploaded", { artistId, mediaId: stored.id, kind: inspected.kind, size: bytes.length, variants: stored.variants.length });
    return item;
  } catch (error) {
    await stored.discard();
    throw error;
  }
}

type Inspected = { kind: MediaKind; contentType: string; width?: number; height?: number };

/**
 * Store an upload's files under a new media id: the original, an image's
 * sizes and an audio file's web copy. Its row is added after, by the caller,
 * who calls `discard` if that fails. Nothing is left stored when this fails.
 */
export async function storeMediaFiles(storage: MediaStorage, artistId: string, bytes: Uint8Array, inspected: Inspected, audioEncoder?: AudioEncoder) {
  const id = randomUUID();
  const discard = () => storage.deleteFolder(mediaKeys.folder(artistId, id));
  await storage.put(mediaKeys.original(artistId, id), bytes);
  try {
    const variants = inspected.kind === "image" ? await storeImageVariants(storage, artistId, id, bytes, inspected.width!, () => new WorkspaceError("media-unsupported", "file")) : [];
    const webCopy = await storeWebCopy(storage, artistId, id, inspected.contentType, bytes, audioEncoder);
    return { id, bytes, inspected, variants, webCopy, discard };
  } catch (error) {
    await discard();
    throw error;
  }
}

/** The media row for files stored by `storeMediaFiles`. */
export function newMediaRow(artistId: string, stored: Awaited<ReturnType<typeof storeMediaFiles>>, filename: string, by: { altText: string | null; uploadedBy: string | null }) {
  const { id, bytes, inspected, variants, webCopy } = stored;
  return {
    id,
    artistId,
    kind: inspected.kind,
    title: titleFromFilename(filename),
    filename,
    contentType: inspected.contentType,
    size: bytes.length,
    width: inspected.width ?? null,
    height: inspected.height ?? null,
    variants,
    webCopy,
    contentHash: hashOf(bytes),
    altText: by.altText,
    uploadedBy: by.uploadedBy,
  } satisfies typeof media.$inferInsert;
}

/** Stores the web-friendly copy of a WAV or FLAC upload (src/media/audio-copy.ts); whether there now is one. */
async function storeWebCopy(storage: MediaStorage, artistId: string, mediaId: string, contentType: string, bytes: Uint8Array, encoder?: AudioEncoder) {
  const copy = await makeWebCopy(contentType, bytes, encoder, { artistId, mediaId });
  if (copy) await storage.put(mediaKeys.webCopy(artistId, mediaId), copy);
  return copy !== null;
}

/** A file sent to the library, checked: its bytes and what they turned out to be. */
async function readUpload(file: File) {
  if (file.size === 0) throw new WorkspaceError("media-missing", "file");
  if (file.size > Math.max(...Object.values(MEDIA_SIZE_LIMITS))) throw new WorkspaceError("media-too-large", "file");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const inspected = await inspectUpload(bytes);
  if (!inspected.ok) throw new WorkspaceError(inspected.reason === "image-too-large" ? "media-too-large" : "media-unsupported", "file");
  if (bytes.length > MEDIA_SIZE_LIMITS[inspected.kind]) throw new WorkspaceError("media-too-large", "file");
  return { bytes, inspected: { ...inspected, kind: inspected.kind } };
}

/** Alt text as kept: trimmed, null when there is none. Refused when too long, or when it says nothing, such as "photo" or the image's own file name. */
export function checkedAltText(raw: string | undefined, filename?: string) {
  const altText = need(CHECKS.altText(raw ?? ""), "altText");
  const stem = filename?.replace(/\.[a-z0-9]+$/i, "").trim().toLowerCase();
  if (altText && stem && altText.toLowerCase() === stem) throw new WorkspaceError("alt-text-unhelpful", "altText");
  return altText || null;
}

const hashOf = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Of the items just added, those whose file was already in the Artist's library, each with the earlier item. */
export async function duplicatesOf(db: Db, artistId: string, mediaIds: readonly string[]) {
  if (mediaIds.length === 0) return [];
  const added = await db.select().from(media).where(and(eq(media.artistId, artistId), inArray(media.id, [...mediaIds]), isNotNull(media.contentHash)));
  if (added.length === 0) return [];
  const sameFile = await db
    .select({ id: media.id, filename: media.filename, hash: media.contentHash, createdAt: media.createdAt })
    .from(media)
    .where(and(eq(media.artistId, artistId), inArray(media.contentHash, added.map((item) => item.contentHash!))))
    .orderBy(asc(media.createdAt), asc(media.id));
  return added.flatMap((item) => {
    // Copies added at the same moment (one batch) count the one with the lower id as the earlier.
    const before = (other: (typeof sameFile)[number]) => other.createdAt < item.createdAt || (other.createdAt.getTime() === item.createdAt.getTime() && other.id < item.id);
    const earlier = sameFile.find((other) => other.hash === item.contentHash && before(other));
    return earlier ? [{ id: item.id, filename: item.filename, earlier: { id: earlier.id, filename: earlier.filename } }] : [];
  });
}

/**
 * Swap a media item's file for another of the same kind, keeping the item, its title, tags and
 * every place it is used. Its Site addresses change (`fileVersion`), so no old copy is shown.
 */
export async function replaceMediaFile(db: Db, actor: Actor, artistId: string, mediaId: string, file: File, options: Options = {}) {
  const item = await findMedia(db, actor, artistId, mediaId);
  await requireMayChangeMedia(db, actor, item);
  const { bytes, inspected } = await readUpload(file);
  if (inspected.kind !== item.kind) throw new WorkspaceError("media-replace-kind", "file");
  const storage = options.storage ?? mediaStorage();
  await storage.put(mediaKeys.original(item.artistId, item.id), bytes);
  const variants =
    inspected.kind === "image" ? await storeImageVariants(storage, item.artistId, item.id, bytes, inspected.width!, () => new WorkspaceError("media-unsupported", "file")) : [];
  const webCopy = await storeWebCopy(storage, item.artistId, item.id, inspected.contentType, bytes, options.audioEncoder);
  const [replaced] = await db
    .update(media)
    .set({
      filename: cleanFilename(file.name),
      contentType: inspected.contentType,
      size: bytes.length,
      width: inspected.width ?? null,
      height: inspected.height ?? null,
      variants,
      webCopy,
      contentHash: hashOf(bytes),
      fileVersion: sql`${media.fileVersion} + 1`,
    })
    .where(eq(media.id, item.id))
    .returning();
  log.info("media.replaced", { artistId: item.artistId, mediaId: item.id, size: bytes.length });
  return replaced;
}

/** Add tags to a media item, or take tags off it, keeping its others. A photo or video must keep one. */
export async function retagMedia(db: Db, actor: Actor, artistId: string, mediaId: string, change: { add?: readonly string[]; remove?: readonly string[]; createSimilar?: boolean }) {
  const item = await findMedia(db, actor, artistId, mediaId);
  await requireMayChangeMedia(db, actor, item);
  const removed = new Set((change.remove ?? []).map(normaliseTag));
  await db.transaction(async (tx) => {
    // Read and written in one transaction, locking the item, so tags changed meanwhile aren't lost.
    await tx.select({ id: media.id }).from(media).where(eq(media.id, item.id)).for("update");
    const now = (await tagsOfMedia(tx, [item.id])).get(item.id) ?? [];
    const names = [...now.filter((name) => !removed.has(name)), ...(change.add ?? [])];
    await setMediaTags(tx, item.artistId, item, { names, createSimilar: change.createSimilar ?? false });
  });
  log.info("media.updated", { artistId: item.artistId, mediaId: item.id });
}

/** Set the important part of a photo, as whole percentages across and down; null puts it back in the middle. */
export async function setFocalPoint(db: Db, actor: Actor, artistId: string, mediaId: string, point: { x: number; y: number } | null) {
  const item = await findMedia(db, actor, artistId, mediaId);
  await requireMayChangeMedia(db, actor, item);
  const within = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100;
  if (item.kind !== "image" || (point && !(within(point.x) && within(point.y)))) throw new WorkspaceError("focal-point-invalid", "focal");
  await db.update(media).set({ focalX: point?.x ?? null, focalY: point?.y ?? null }).where(eq(media.id, item.id));
  log.info("media.updated", { artistId: item.artistId, mediaId: item.id });
}

/** Whether anything uses a media item, live or in a Draft: the same places `mediaWithUsage` lists (media_usage, #154). */
const usedSql = sql`exists (select 1 from ${mediaUsage} u where u.media_id = ${media.id})`;

export const isMediaKind = (value: string | undefined): value is MediaKind => (mediaKind.enumValues as readonly (string | undefined)[]).includes(value);

/** The Artist's media, newest first unless sorted otherwise; `q` matches titles and file names, `type` narrows to one kind of media, `tag` to one tag, `tagged: "none"` to untagged items, `alt: "missing"` to images needing alt text, `used: "no"` to items nothing uses, `format: "captions"` to WebVTT captions files, and `year` to those added that year; `ids` (checked as ids already) to just those items. */
export async function listMedia(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest; ids?: readonly string[] } = {}) {
  await requireOnArtist(db, actor, artistId, "use-media");
  const { filter = {}, page, ids } = options;
  const where = and(
    eq(media.artistId, artistId),
    ids ? (ids.length > 0 ? inArray(media.id, [...ids]) : sql`false`) : undefined,
    isMediaKind(filter.type) ? eq(media.kind, filter.type) : undefined,
    searchWhere(filter.q?.trim(), media.title, media.filename),
    filter.tag ? sql`exists (select 1 from media_item_tags it join media_tags t on t.id = it.tag_id where it.media_id = ${media.id} and t.name = ${normaliseTag(filter.tag)})` : undefined,
    filter.tagged === "none" ? sql`not exists (select 1 from media_item_tags it where it.media_id = ${media.id})` : undefined,
    filter.alt === "missing" ? and(eq(media.kind, "image"), isNull(media.altText), eq(media.decorative, false)) : undefined,
    filter.used === "no" ? sql`not ${usedSql}` : undefined,
    filter.format === "captions" ? eq(media.contentType, "text/vtt") : undefined,
    /^\d{4}$/.test(filter.year ?? "") ? sql`extract(year from ${media.createdAt} at time zone 'Europe/London') = ${Number(filter.year)}` : undefined,
  );
  const order =
    filter.sort === "oldest" ? [asc(media.createdAt), asc(media.id)] : filter.sort === "title" ? [asc(sql`lower(${media.title})`), asc(media.id)] : [desc(media.createdAt), desc(media.id)];
  return fetchPage(page, () => countRows(db, media, where), (limit, offset) => limited(db.select().from(media).where(where).orderBy(...order).$dynamic(), limit, offset));
}

/** One media item of the Artist, for those who may use its media library. */
export async function findMedia(db: Db, actor: Actor, artistId: string, mediaId: string) {
  await requireOnArtist(db, actor, artistId, "use-media");
  return mediaOf(db, artistId, mediaId);
}

/** Rename a media item and, for images, say what it shows (or that it is decorative) and set its caption and credit, and its tags (each kept as they are when left out). */
export async function updateMedia(
  db: Db,
  actor: Actor,
  artistId: string,
  mediaId: string,
  input: { title: string; altText: string; decorative: boolean; caption?: string; credit?: string; tags?: TagInput },
) {
  const item = await findMedia(db, actor, artistId, mediaId);
  await requireMayChangeMedia(db, actor, item);
  const image = item.kind === "image";
  // Every field is checked, so a refused form lists all its problems at once.
  const { title, altText, caption, credit } = await checkFieldsAsync({
    title: () => need(CHECKS.name(input.title), "title"),
    tags: async () => (input.tags ? await checkMediaTags(db, item.artistId, item, input.tags) : undefined),
    altText: async () => {
      const altText = checkedAltText(input.altText, item.filename) ?? "";
      // Pages and Content are only published once their images are described, so the description can't be taken away while in use.
      if (image && !altText && !input.decorative && (item.altText || item.decorative)) {
        const [usage, content] = await Promise.all([pagesUsing(db, item), contentUsing(db, item)]);
        if (usage.length > 0 || content.length > 0) throw new WorkspaceError("alt-text-in-use", "altText");
      }
      return altText;
    },
    caption: () => (input.caption === undefined ? undefined : need(CHECKS.caption(input.caption), "caption")),
    credit: () => (input.credit === undefined ? undefined : need(CHECKS.credit(input.credit), "credit")),
  });
  await db.transaction(async (tx) => {
    await tx
      .update(media)
      .set({
        title,
        altText: image && altText && !input.decorative ? altText : null,
        decorative: image && input.decorative,
        ...(caption === undefined ? {} : { caption: image ? caption : "" }),
        ...(credit === undefined ? {} : { credit: image ? credit : "" }),
      })
      .where(eq(media.id, item.id));
    if (input.tags) await setMediaTags(tx, item.artistId, item, input.tags);
  });
  log.info("media.updated", { artistId, mediaId: item.id });
}

/** A media item, and the Pages of the Artist's Sites and the Content items (News posts, Releases, Songs, galleries, the profile and Line-up, photos in their rich text included) that use it, live or in a Draft. */
export async function mediaWithUsage(db: Db, actor: Actor, artistId: string, mediaId: string) {
  const item = await findMedia(db, actor, artistId, mediaId);
  const [usage, content] = await Promise.all([pagesUsing(db, item), contentUsing(db, item)]);
  return { item, usage, content };
}

/** A Content item that uses a media item, for the admin's "used by" lists. */
export type ContentUsage = { type: ContentType | "profile" | "lineup-member"; id: string; title: string };

async function contentUsing(db: Db, item: MediaItem): Promise<ContentUsage[]> {
  // Kept by the database from every media id each item mentions, live or in its Draft (media_usage, #154).
  const uses = (kind: string, id: PgColumn) => sql`exists (select 1 from ${mediaUsage} u where u.media_id = ${item.id} and u.source_kind = ${kind} and u.source_id = ${id})`;
  const [news, records, songList, galleries, videoSets, profiles, members] = await Promise.all([
    db.select({ id: newsPosts.id, title: newsPosts.title }).from(newsPosts).where(and(eq(newsPosts.artistId, item.artistId), uses("news", newsPosts.id))),
    db.select({ id: releases.id, title: releases.title }).from(releases).where(and(eq(releases.artistId, item.artistId), uses("release", releases.id))),
    db.select({ id: songs.id, title: songs.title }).from(songs).where(and(eq(songs.artistId, item.artistId), uses("song", songs.id))),
    db
      .select({ id: photoGalleries.id, title: photoGalleries.title })
      .from(photoGalleries)
      .where(and(eq(photoGalleries.artistId, item.artistId), uses("photo-gallery", photoGalleries.id))),
    db
      .select({ id: videoGalleries.id, title: videoGalleries.title })
      .from(videoGalleries)
      .where(and(eq(videoGalleries.artistId, item.artistId), uses("video-gallery", videoGalleries.id))),
    db.select({ id: artistProfiles.artistId }).from(artistProfiles).where(and(eq(artistProfiles.artistId, item.artistId), uses("profile", artistProfiles.artistId))),
    db.select({ id: lineupMembers.id, title: lineupMembers.name }).from(lineupMembers).where(and(eq(lineupMembers.artistId, item.artistId), uses("lineup-member", lineupMembers.id))),
  ]);
  return [
    ...news.map((n) => ({ type: "news" as const, ...n })),
    ...records.map((r) => ({ type: "release" as const, ...r })),
    ...songList.map((r) => ({ type: "song" as const, ...r })),
    ...galleries.map((g) => ({ type: "photo-gallery" as const, ...g })),
    ...videoSets.map((g) => ({ type: "video-gallery" as const, ...g })),
    ...profiles.map((p) => ({ type: "profile" as const, id: p.id, title: "Artist profile" })),
    ...members.map((m) => ({ type: "lineup-member" as const, ...m })),
  ];
}

/**
 * Changing or deleting a media item changes every live Site using it at once.
 * An Artist contributor whose changes need Approval may do it only to their own
 * uploads that nothing live uses yet; everyone else who may use the library may.
 */
async function requireMayChangeMedia(db: Db, actor: Actor, item: MediaItem) {
  const access = await accessToArtist(db, actor, item.artistId);
  if (access?.role !== "contributor" || roleAllows(access, "edit-live-content")) return;
  if (item.uploadedBy !== actor.id || (await inLiveUse(db, item))) throw new WorkspaceError("media-live-needs-staff");
}

/** Whether a live Site shows the media item: on a published Page or live Content, the Artist profile or a Line-up member. */
async function inLiveUse(db: Db, item: MediaItem) {
  const mentions = `%${item.id}%`;
  const live = (table: { artistId: PgColumn; publishedAt: PgColumn }) => and(eq(table.artistId, item.artistId), isNotNull(table.publishedAt));
  const checks = await Promise.all([
    db
      .select({ id: newsPosts.id })
      .from(newsPosts)
      .where(and(live(newsPosts), or(eq(newsPosts.coverImage, item.id), sql`${newsPosts.body}::text like ${mentions}`)))
      .limit(1),
    db
      .select({ id: releases.id })
      .from(releases)
      .where(and(live(releases), or(eq(releases.artwork, item.id), sql`${releases.story}::text like ${mentions}`)))
      .limit(1),
    db.select({ id: songs.id }).from(songs).where(and(live(songs), sql`${songs.notes}::text like ${mentions}`)).limit(1),
    db
      .select({ id: photoGalleries.id })
      .from(photoGalleries)
      .where(and(live(photoGalleries), or(eq(photoGalleries.cover, item.id), sql`${photoGalleries.photos}::text like ${mentions}`)))
      .limit(1),
    db
      .select({ id: videoGalleries.id })
      .from(videoGalleries)
      .where(and(live(videoGalleries), or(eq(videoGalleries.cover, item.id), sql`${videoGalleries.videos}::text like ${mentions}`)))
      .limit(1),
    db
      .select({ id: artistProfiles.artistId })
      .from(artistProfiles)
      .where(
        and(
          eq(artistProfiles.artistId, item.artistId),
          or(
            eq(artistProfiles.logo, item.id),
            eq(artistProfiles.techRider, item.id),
            sql`${artistProfiles.heroImages}::text like ${mentions}`,
            sql`${artistProfiles.pressPhotos}::text like ${mentions}`,
            sql`${artistProfiles.longBio}::text like ${mentions}`,
          ),
        ),
      )
      .limit(1),
    db.select({ id: lineupMembers.id }).from(lineupMembers).where(and(eq(lineupMembers.artistId, item.artistId), eq(lineupMembers.photo, item.id))).limit(1),
    db
      .select({ id: componentInstances.id })
      .from(componentInstances)
      .innerJoin(pages, eq(componentInstances.pageId, pages.id))
      .innerJoin(sites, eq(pages.siteId, sites.id))
      .where(and(eq(sites.artistId, item.artistId), sql`${componentInstances.props}::text like ${mentions}`))
      .limit(1),
  ]);
  return checks.some((rows) => rows.length > 0);
}

async function pagesUsing(db: Db, item: MediaItem) {
  return db
    .select({ pageId: pages.id, title: pages.title, path: pages.path, siteName: sites.name })
    .from(mediaUsage)
    .innerJoin(pages, eq(pages.id, mediaUsage.sourceId))
    .innerJoin(sites, eq(pages.siteId, sites.id))
    .where(and(eq(mediaUsage.mediaId, item.id), eq(mediaUsage.sourceKind, "page"), eq(sites.artistId, item.artistId)));
}

/** Remove a media item and its files. Anything still using it simply stops showing it. */
export async function deleteMedia(db: Db, actor: Actor, artistId: string, mediaId: string, options: Options = {}) {
  const item = await findMedia(db, actor, artistId, mediaId);
  await requireMayChangeMedia(db, actor, item);
  await db.delete(media).where(eq(media.id, item.id));
  await (options.storage ?? mediaStorage()).deleteFolder(mediaKeys.folder(item.artistId, item.id));
  log.info("media.deleted", { artistId: item.artistId, mediaId: item.id });
}

/** Delete a media item only if nothing uses it, live or in a Draft; otherwise refuse with media-in-use. */
export async function deleteUnusedMedia(db: Db, actor: Actor, artistId: string, mediaId: string, options: Options = {}) {
  const { usage, content } = await mediaWithUsage(db, actor, artistId, mediaId);
  if (usage.length > 0 || content.length > 0) throw new WorkspaceError("media-in-use");
  await deleteMedia(db, actor, artistId, mediaId, options);
}

/** The items among `ids` that belong to this Artist: what a Site needs to show them, or publishing to check them. */
export async function loadArtistMedia(db: Pick<Db, "select">, artistId: string, ids: string[]) {
  const wanted = [...new Set(ids.filter(isUuid))];
  const rows = wanted.length ? await db.select().from(media).where(and(eq(media.artistId, artistId), inArray(media.id, wanted))) : [];
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * One stored file of a media item, if the item belongs to this Artist: a
 * resized copy (`w640.webp`) of an image, the MP3 copy (`web.mp3`) of a WAV or
 * FLAC, or the original of anything.
 */
export async function readMediaFile(db: Db, artistId: string, mediaId: string, file: string, options: Options = {}) {
  if (!isUuid(mediaId) || !isUuid(artistId)) return null;
  const [item] = await db.select().from(media).where(and(eq(media.id, mediaId), eq(media.artistId, artistId)));
  if (!item) return null;
  const width = /^w(\d{1,5})\.webp$/.exec(file)?.[1];
  const storage = options.storage ?? mediaStorage();
  if (item.kind === "image") {
    if (file === SOCIAL_JPEG) return socialJpeg(storage, item);
    if (!width || !item.variants.includes(Number(width))) return null;
    const bytes = await storage.get(mediaKeys.variant(item.artistId, item.id, Number(width)));
    return bytes && { bytes, contentType: "image/webp", item };
  }
  if (file === WEB_COPY_FILE && item.webCopy) {
    const bytes = await storage.get(mediaKeys.webCopy(item.artistId, item.id));
    return bytes && { bytes, contentType: "audio/mpeg", item };
  }
  if (file !== "original") return null;
  const bytes = await storage.get(mediaKeys.original(item.artistId, item.id));
  return bytes && { bytes, contentType: item.contentType, item };
}

/**
 * An image as a JPEG for social networks that take nothing else (Instagram),
 * at `/_media/<id>/social.jpg` on the Artist's Sites: made from its largest
 * copy up to 1600 wide, with no metadata, on the first request, and stored
 * beside its other copies so later requests cost nothing.
 */
export const SOCIAL_JPEG = "social.jpg";

async function socialJpeg(storage: ReturnType<typeof mediaStorage>, item: typeof media.$inferSelect) {
  const key = mediaKeys.socialJpeg(item.artistId, item.id);
  const stored = await storage.get(key);
  if (stored) return { bytes: stored, contentType: "image/jpeg", item };
  const width = [...item.variants].filter((w) => w <= 1600).sort((a, b) => b - a)[0] ?? Math.min(...item.variants);
  if (!Number.isFinite(width)) return null;
  const webp = await storage.get(mediaKeys.variant(item.artistId, item.id, width));
  if (!webp) return null;
  const bytes = new Uint8Array(await sharp(webp).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer());
  await storage.put(key, bytes);
  return { bytes, contentType: "image/jpeg", item };
}

async function mediaOf(db: Db, artistId: string, mediaId: string) {
  if (!isUuid(mediaId)) throw new WorkspaceError("media-not-found");
  const [item] = await db.select().from(media).where(and(eq(media.id, mediaId), eq(media.artistId, artistId)));
  if (!item) throw new WorkspaceError("media-not-found");
  return item;
}

/** A file name safe to keep and offer for download: no paths, control characters or quotes. */
export function cleanFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f"<>]/g, "").trim().slice(0, 200);
  return clean || "upload";
}

export function titleFromFilename(filename: string) {
  return filename.replace(/\.[a-z0-9]{1,5}$/i, "").replace(/[_]+/g, " ").trim() || filename;
}

/** The Artist whose media library this is, for those who may use it. */
export async function artistForMedia(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "use-media");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  if (!artist) throw new WorkspaceError("artist-not-found");
  return artist;
}

export { formatSize } from "./media-display";

/** Whether an image still needs alt text before it can be shown accessibly. */
export function needsAltText(item: Pick<MediaItem, "kind" | "altText" | "decorative">) {
  return item.kind === "image" && !item.altText && !item.decorative;
}

/** The smallest stored copy of an image, for admin thumbnails; null for anything else. `libraryPath` is the admin media library's path. */
export function mediaThumbnail(libraryPath: string, item: Pick<MediaItem, "id" | "kind" | "variants" | "fileVersion">) {
  return item.kind === "image" && item.variants.length > 0 ? `${libraryPath}/${item.id}/file/w${item.variants[0]}.webp?v=${item.fileVersion}` : null;
}
