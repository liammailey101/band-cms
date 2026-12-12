import { randomUUID } from "node:crypto";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest, type Paged } from "@/db/paging";
import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, fanStories, fanStoryPhotos, gigs, sites, type FanStoryStatus } from "../db/schema";
import { listVisibleArtists, requireOnArtist, roleAllows, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { isoSiteDate } from "../content/dates";
import { gigName } from "../content/gig-names";
import { storeImageVariants } from "../media/image-variants";
import { inspectUpload } from "../media/inspect";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import type { FanSite } from "./fan-sign-in";

/**
 * Fan stories (CONTEXT.md: Fan story): signed-in Fans send a story with
 * photos, optionally about one of the Artist's Gigs. Owners and Editors
 * approve or decline it; only approved stories show on the Artist's Sites.
 * Photos are kept only as resized WebP copies, without their metadata (GPS).
 */

type Options = { storage?: MediaStorage };

export const FAN_STORY_LIMITS = { authorName: 60, title: 150, body: 5000, photos: 4, altText: 300, photoBytes: 10 * 1024 * 1024, perDay: 3 } as const;

/** Why a story wasn't taken, and which field to point the Fan at. The Fan stories Component words each. */
export const FAN_STORY_PROBLEMS = ["author-name", "title", "body", "gig", "photo", "photo-alt", "too-many-photos", "limit"] as const;
export type FanStoryProblem = (typeof FAN_STORY_PROBLEMS)[number];

/** The form's field names for photo `slot` (1 to 4): the file and its description. */
export const photoFieldNames = (slot: number) => ({ file: `photo${slot}`, alt: `alt${slot}` });

export type FanStorySubmission = {
  authorName: string;
  title: string;
  body: string;
  gigId: string;
  photos: { file: File; altText: string }[];
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** A photo that passed inspection but couldn't be resized. */
class PhotoUnreadable extends Error {
  constructor(readonly slot: number) {
    super("photo-unreadable");
  }
}

/**
 * Take a signed-in Fan's story for Staff to approve. Returns the problem
 * instead when something isn't right; nothing is stored then.
 */
export async function submitFanStory(
  db: Db,
  input: { site: FanSite; fan: { id: string }; story: FanStorySubmission; now?: Date },
  options: Options = {},
): Promise<{ ok: true; storyId: string } | { ok: false; problem: FanStoryProblem; photo?: number }> {
  const now = input.now ?? new Date();
  const { site, fan, story } = input;
  const context = { artistId: site.artistId, siteId: site.id, fanId: fan.id };
  /** `photo` is which photo (from 1) is at fault, for the form to point at it. */
  const refuse = (problem: FanStoryProblem, photo?: number) => {
    log.info("fan.story.refused", { ...context, problem, photo: photo ?? null });
    return { ok: false as const, problem, ...(photo ? { photo } : {}) };
  };
  const authorName = story.authorName.trim();
  if (!authorName || authorName.length > FAN_STORY_LIMITS.authorName) return refuse("author-name");
  const title = story.title.trim();
  if (!title || title.length > FAN_STORY_LIMITS.title) return refuse("title");
  const body = story.body.trim();
  if (!body || body.length > FAN_STORY_LIMITS.body) return refuse("body");
  const gigId = story.gigId.trim() || null;
  if (gigId) {
    const [gig] = isUuid(gigId)
      ? await db
          .select({ id: gigs.id })
          .from(gigs)
          // Past Gigs only, as the form offers: a story is about a Gig that has happened.
          .where(and(eq(gigs.id, gigId), eq(gigs.artistId, site.artistId), isNotNull(gigs.publishedAt), lt(gigs.date, isoSiteDate(now))))
      : [];
    if (!gig) return refuse("gig");
  }
  // Each photo keeps its slot number (1 to 4), so a problem names the right one.
  const photos = story.photos.map((photo, i) => ({ ...photo, slot: i + 1 })).filter((photo) => photo.file.size > 0);
  if (story.photos.length > FAN_STORY_LIMITS.photos) return refuse("too-many-photos");
  for (const photo of photos) {
    const alt = photo.altText.trim();
    if (!alt || alt.length > FAN_STORY_LIMITS.altText) return refuse("photo-alt", photo.slot);
    if (photo.file.size > FAN_STORY_LIMITS.photoBytes) return refuse("photo", photo.slot);
  }
  const [recent] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fanStories)
    .where(and(eq(fanStories.fanId, fan.id), sql`${fanStories.createdAt} > ${new Date(now.getTime() - DAY_MS)}`));
  if (recent.count >= FAN_STORY_LIMITS.perDay) return refuse("limit");

  // Check every photo before storing any.
  const inspected: { bytes: Uint8Array; width: number; height: number; altText: string; slot: number }[] = [];
  for (const photo of photos) {
    const bytes = new Uint8Array(await photo.file.arrayBuffer());
    const found = await inspectUpload(bytes);
    if (!found.ok || found.kind !== "image") return refuse("photo", photo.slot);
    inspected.push({ bytes, width: found.width!, height: found.height!, altText: photo.altText.trim(), slot: photo.slot });
  }

  const storage = options.storage ?? mediaStorage();
  const storyId = randomUUID();
  const stored: string[] = [];
  try {
    const rows: (typeof fanStoryPhotos.$inferInsert)[] = [];
    for (const [position, photo] of inspected.entries()) {
      const id = randomUUID();
      stored.push(id);
      const variants = await storeImageVariants(storage, site.artistId, id, photo.bytes, photo.width, () => new PhotoUnreadable(photo.slot));
      rows.push({ id, storyId, artistId: site.artistId, position, width: photo.width, height: photo.height, variants, altText: photo.altText });
    }
    await db.transaction(async (tx) => {
      await tx.insert(fanStories).values({ id: storyId, artistId: site.artistId, fanId: fan.id, siteId: site.id, authorName, title, body, gigId, createdAt: now });
      if (rows.length) await tx.insert(fanStoryPhotos).values(rows);
    });
  } catch (error) {
    for (const id of stored) await storage.deleteFolder(mediaKeys.folder(site.artistId, id));
    if (error instanceof PhotoUnreadable) return refuse("photo", error.slot);
    throw error;
  }
  log.info("fan.story.submitted", { ...context, storyId, photos: inspected.length });
  return { ok: true, storyId };
}

/* ---------- Staff ---------- */

/** A Fan story waiting for Approval, for the Approval queue. */
export type QueuedFanStory = { id: string; artistId: string; artistName: string; title: string; authorName: string; submittedAt: Date };

/** Every Fan story waiting for this Staff member's Approval, oldest first, across the Artists they may approve for. */
export async function fanStoryQueue(db: Db, actor: Actor, page?: PageRequest): Promise<Paged<QueuedFanStory>> {
  const approvable = (await listVisibleArtists(db, actor)).filter((artist) => roleAllows(artist.access, "approve-content"));
  const where = and(
    eq(fanStories.status, "pending"),
    approvable.length > 0 ? inArray(fanStories.artistId, approvable.map((artist) => artist.id)) : sql`false`,
  );
  return fetchPage(page, () => countRows(db, fanStories, where), (limit, offset) =>
    limited(
      db
        .select({ id: fanStories.id, artistId: fanStories.artistId, artistName: artists.name, title: fanStories.title, authorName: fanStories.authorName, submittedAt: fanStories.createdAt })
        .from(fanStories)
        .innerJoin(artists, eq(artists.id, fanStories.artistId))
        .where(where)
        .orderBy(asc(fanStories.createdAt), asc(fanStories.id))
        .$dynamic(),
      limit,
      offset,
    ),
  );
}

/** The Artist's Fan stories, newest first, every status, for Staff who approve them. */
export async function listFanStories(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest } = {}) {
  await requireOnArtist(db, actor, artistId, "approve-content");
  const { filter = {}, page } = options;
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  const where = and(
    eq(fanStories.artistId, artistId),
    searchWhere(filter.q, fanStories.title, fanStories.authorName),
    filter.status ? sql`${fanStories.status}::text = ${filter.status}` : undefined,
  );
  const order = filter.sort === "oldest" ? [asc(fanStories.createdAt), asc(fanStories.id)] : [desc(fanStories.createdAt), desc(fanStories.id)];
  const stories = await fetchPage(page, () => countRows(db, fanStories, where), (limit, offset) =>
    limited(
      db
        .select({ id: fanStories.id, title: fanStories.title, authorName: fanStories.authorName, status: fanStories.status, createdAt: fanStories.createdAt })
        .from(fanStories)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    ),
  );
  return { artist, stories };
}

/** One Fan story with its photos and Gig, for Staff deciding on it. */
export async function fanStoryForStaff(db: Db, actor: Actor, artistId: string, storyId: string) {
  await requireOnArtist(db, actor, artistId, "approve-content");
  const story = await storyOf(db, artistId, storyId);
  const [photos, gig, site] = await Promise.all([
    photosOf(db, [story.id]),
    story.gigId ? db.select({ venue: gigs.venue, city: gigs.city, date: gigs.date }).from(gigs).where(eq(gigs.id, story.gigId)) : [],
    story.siteId ? db.select({ name: sites.name }).from(sites).where(eq(sites.id, story.siteId)) : [],
  ]);
  return { ...story, photos: photos.get(story.id) ?? [], gig: gig[0] ? { name: gigName(gig[0]), date: gig[0].date } : null, siteName: site[0]?.name ?? null };
}

/** Approve a Fan story: it shows on every Site of the Artist with the Fan stories Component. */
export async function approveFanStory(db: Db, actor: Actor, artistId: string, storyId: string) {
  await decide(db, actor, artistId, storyId, "approved");
}

/** Decline a Fan story, or take an approved one down: it stops showing on Sites. */
export async function declineFanStory(db: Db, actor: Actor, artistId: string, storyId: string) {
  await decide(db, actor, artistId, storyId, "declined");
}

async function decide(db: Db, actor: Actor, artistId: string, storyId: string, status: Exclude<FanStoryStatus, "pending">) {
  await requireOnArtist(db, actor, artistId, "approve-content");
  const story = await storyOf(db, artistId, storyId);
  await db.update(fanStories).set({ status, decidedBy: actor.id, decidedAt: new Date() }).where(and(eq(fanStories.id, storyId), eq(fanStories.artistId, artistId)));
  // `from` tells a decline from taking an approved story down.
  log.info(status === "approved" ? "fan.story.approved" : "fan.story.declined", { artistId, storyId, staffId: actor.id, from: story.status });
}

/** Delete a Fan story and its photos for good. */
export async function deleteFanStory(db: Db, actor: Actor, artistId: string, storyId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "approve-content");
  await storyOf(db, artistId, storyId);
  const photos = await db.select({ id: fanStoryPhotos.id }).from(fanStoryPhotos).where(eq(fanStoryPhotos.storyId, storyId));
  await db.delete(fanStories).where(and(eq(fanStories.id, storyId), eq(fanStories.artistId, artistId)));
  const storage = options.storage ?? mediaStorage();
  for (const photo of photos) await storage.deleteFolder(mediaKeys.folder(artistId, photo.id));
  log.info("fan.story.deleted", { artistId, storyId, staffId: actor.id });
}

async function storyOf(db: Pick<Db, "select">, artistId: string, storyId: string) {
  if (!isUuid(storyId)) throw new WorkspaceError("fan-story-not-found");
  const [story] = await db.select().from(fanStories).where(and(eq(fanStories.id, storyId), eq(fanStories.artistId, artistId)));
  if (!story) throw new WorkspaceError("fan-story-not-found");
  return story;
}

/* ---------- Sites ---------- */

export type FanStoryPhoto = { id: string; width: number; height: number; variants: number[]; altText: string };

/** Each story's photos, in order. */
async function photosOf(db: Pick<Db, "select">, storyIds: string[]) {
  const byStory = new Map<string, FanStoryPhoto[]>();
  if (storyIds.length === 0) return byStory;
  const rows = await db
    .select({ storyId: fanStoryPhotos.storyId, id: fanStoryPhotos.id, width: fanStoryPhotos.width, height: fanStoryPhotos.height, variants: fanStoryPhotos.variants, altText: fanStoryPhotos.altText })
    .from(fanStoryPhotos)
    .where(inArray(fanStoryPhotos.storyId, storyIds))
    .orderBy(asc(fanStoryPhotos.position));
  for (const { storyId, ...photo } of rows) byStory.set(storyId, [...(byStory.get(storyId) ?? []), photo]);
  return byStory;
}

/** A story as Sites show it. */
export type SiteFanStory = {
  id: string;
  authorName: string;
  title: string;
  body: string;
  approvedAt: Date;
  gig: { id: string; slug: string; date: string; name: string } | null;
  photos: FanStoryPhoto[];
};

/** One page of the Artist's approved stories, newest approved first, and how many there are in all. */
export async function approvedFanStories(db: Pick<Db, "select">, artistId: string, page: { limit: number; offset: number }): Promise<{ stories: SiteFanStory[]; total: number }> {
  const where = and(eq(fanStories.artistId, artistId), eq(fanStories.status, "approved"));
  const [rows, [{ total }]] = await Promise.all([
    db
      .select({
        id: fanStories.id,
        authorName: fanStories.authorName,
        title: fanStories.title,
        body: fanStories.body,
        approvedAt: fanStories.decidedAt,
        gigId: gigs.id,
        gigSlug: gigs.slug,
        gigDate: gigs.date,
        gigVenue: gigs.venue,
        gigCity: gigs.city,
      })
      .from(fanStories)
      // Only a Gig that is still published is named.
      .leftJoin(gigs, and(eq(gigs.id, fanStories.gigId), isNotNull(gigs.publishedAt)))
      .where(where)
      .orderBy(sql`${fanStories.decidedAt} desc nulls last`, desc(fanStories.id))
      .limit(page.limit)
      .offset(page.offset),
    db.select({ total: sql<number>`count(*)::int` }).from(fanStories).where(where),
  ]);
  const photos = await photosOf(db, rows.map((row) => row.id));
  return {
    total,
    stories: rows.map((row) => ({
      id: row.id,
      authorName: row.authorName,
      title: row.title,
      body: row.body,
      approvedAt: row.approvedAt ?? new Date(0),
      gig: row.gigId && row.gigSlug && row.gigDate && row.gigVenue !== null ? { id: row.gigId, slug: row.gigSlug, date: row.gigDate, name: gigName({ venue: row.gigVenue, city: row.gigCity ?? "" }) } : null,
      photos: photos.get(row.id) ?? [],
    })),
  };
}

/**
 * One resized copy (`w640.webp`) of a Fan story photo, if it belongs to this
 * Artist (and, given `storyId`, that story); with `approvedOnly`, only once
 * its story is approved (for Sites).
 */
export async function readFanStoryPhoto(db: Db, artistId: string, photoId: string, file: string, options: Options & { approvedOnly: boolean; storyId?: string }) {
  if (!isUuid(photoId) || !isUuid(artistId)) return null;
  const [photo] = await db
    .select({ id: fanStoryPhotos.id, storyId: fanStoryPhotos.storyId, variants: fanStoryPhotos.variants, status: fanStories.status })
    .from(fanStoryPhotos)
    .innerJoin(fanStories, eq(fanStories.id, fanStoryPhotos.storyId))
    .where(and(eq(fanStoryPhotos.id, photoId), eq(fanStoryPhotos.artistId, artistId)));
  if (!photo || (options.approvedOnly && photo.status !== "approved") || (options.storyId !== undefined && photo.storyId !== options.storyId)) return null;
  const width = Number(/^w(\d{1,5})\.webp$/.exec(file)?.[1]);
  if (!photo.variants.includes(width)) return null;
  const bytes = await (options.storage ?? mediaStorage()).get(mediaKeys.variant(artistId, photo.id, width));
  return bytes;
}
