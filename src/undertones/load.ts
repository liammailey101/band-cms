import { isDeepStrictEqual } from "node:util";
import { and, eq, isNotNull } from "drizzle-orm";
import type { AnyPgColumn, PgTable } from "drizzle-orm/pg-core";
import { WorkspaceError } from "../admin/workspace-error";
import type { RichTextBlock } from "../components/rich-text";
import { blocksFromText } from "../components/rich-text-format";
import { socialLinkLabel } from "../content/artist-profile";
import { isLink } from "../content/fields";
import { gigFieldsFromInput } from "../content/gigs";
import { newsFieldsFromInput } from "../content/news";
import { galleryFieldsFromInput } from "../content/photo-galleries";
import { releaseFieldsFromInput } from "../content/releases";
import { richTextFromInput } from "../content/rich-text-input";
import { songFieldsFromInput } from "../content/songs";
import { videoGalleryFieldsFromInput } from "../content/video-galleries";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { artistProfiles, gigs, media, newsPosts, photoGalleries, releases, songs, videoGalleries, type GalleryVideo } from "../db/schema";
import { storeImageVariants } from "../media/image-variants";
import { inspectUpload } from "../media/inspect";
import { cleanFilename, loadArtistMedia, MEDIA_SIZE_LIMITS, needsAltText, titleFromFilename } from "../media/media";
import { mediaKeys, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { ITEM_KINDS, type MigrationPlan, type Planned, type PlannedMedia, type PlannedNews } from "./plan";

/**
 * Writes a migration plan into one Artist of Band CMS. Each item passes the
 * same checks as the admin's forms, keeps its id from the plan, and is
 * skipped if that id is already there: running it again adds only what is
 * missing and never undoes changes made since. An item that fails its checks
 * is listed and the rest carry on. News posts carried before Band CMS had
 * links get their links' addresses filled in, where their words are unchanged.
 */

const KINDS = [...ITEM_KINDS, "profile"] as const;
type Kind = (typeof KINDS)[number];

export type MigrationResult = {
  added: Record<Kind, number>;
  alreadyThere: Record<Kind, number>;
  /** News posts already there whose links' addresses were filled in. Not "links…": log fields so named are redacted. */
  addressesFilledIn: number;
  /** Fields added to Band CMS after an earlier run, filled in on items already there where still empty. */
  filledIn: { authors: number; descriptions: number; videoDates: number; galleryOrder: number };
  /** News posts already there whose words were changed since, so their links' addresses were left out. */
  addressesNotFilledIn: string[];
  failed: { kind: Kind; sourceId: number; name: string; reason: string }[];
};

export type LoadOptions = {
  storage: MediaStorage;
  /** The bytes of one of the old site's media files, or null when there is no such file. */
  readMediaFile: (filename: string) => Promise<Uint8Array | null>;
};

const counts = () => Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;

const reasonOf = (error: unknown) =>
  error instanceof WorkspaceError ? error.code : isUniqueViolation(error) ? "slug-taken" : error instanceof Error ? error.message : String(error);

export async function loadMigration(db: Db, artistId: string, plan: MigrationPlan, options: LoadOptions): Promise<MigrationResult> {
  const result: MigrationResult = { added: counts(), alreadyThere: counts(), addressesFilledIn: 0, addressesNotFilledIn: [], filledIn: { authors: 0, descriptions: 0, videoDates: 0, galleryOrder: 0 }, failed: [] };
  const fail = (kind: Kind, sourceId: number, name: string, reason: string) => {
    result.failed.push({ kind, sourceId, name, reason });
    log.warn("undertones.item_failed", { artistId, kind, sourceId, reason });
  };
  const exists = async (table: PgTable & { id: AnyPgColumn }, id: string) => (await db.select({ id: table.id }).from(table).where(eq(table.id, id))).length > 0;

  for (const item of plan.media) {
    if (await exists(media, item.id)) {
      result.alreadyThere.media += 1;
      continue;
    }
    try {
      await addMedia(db, artistId, item, options);
      result.added.media += 1;
    } catch (error) {
      fail("media", item.sourceId, item.filename, reasonOf(error));
    }
  }

  // Each Content type: its table, and its form's checks turning planned values into the row's fields.
  async function content<Input extends { slug: string }, Fields extends object>(
    kind: Kind,
    table: PgTable & { id: AnyPgColumn },
    items: Planned<Input>[],
    check: (input: Input) => Fields | Promise<Fields>,
  ) {
    for (const item of items) {
      if (await exists(table, item.id)) {
        result.alreadyThere[kind] += 1;
        continue;
      }
      try {
        const fields = await check(item.input);
        // Written straight in rather than through create and publish, to keep the old dates and the planned id.
        // Live items hold their fields with no Draft; unpublished ones hold them as a Draft too, as the admin makes them.
        const values = item.publishedAt ? { ...fields, publishedAt: item.publishedAt, draft: null } : { ...fields, publishedAt: null, draft: fields };
        await db.insert(table).values({ id: item.id, artistId, ...values } as never);
        result.added[kind] += 1;
      } catch (error) {
        fail(kind, item.sourceId, item.input.slug, reasonOf(error));
      }
    }
  }

  await content("news", newsPosts, plan.news, (input) => newsFieldsFromInput(db, artistId, input));
  for (const item of plan.news) {
    try {
      const outcome = await fillInLinks(db, item);
      if (outcome === "filled in") result.addressesFilledIn += 1;
      if (outcome === "changed since") result.addressesNotFilledIn.push(item.input.slug);
    } catch (error) {
      fail("news", item.sourceId, item.input.slug, reasonOf(error));
    }
  }
  await content("gigs", gigs, plan.gigs, gigFieldsFromInput);
  await content("releases", releases, plan.releases, (input) => releaseFieldsFromInput(db, artistId, input));
  await content("songs", songs, plan.songs, songFieldsFromInput);
  await content("photoGalleries", photoGalleries, plan.photoGalleries, (input) => galleryFieldsFromInput(db, artistId, input));
  await content("videoGalleries", videoGalleries, plan.videoGalleries, (input) => videoGalleryFieldsFromInput(db, artistId, input));

  try {
    await fillInEmptyFields(db, artistId, plan, result.filledIn);
  } catch (error) {
    fail("photoGalleries", 0, "filling in fields added since", reasonOf(error));
  }

  try {
    await addToProfile(db, artistId, plan.profile, result);
  } catch (error) {
    fail("profile", 0, "Artist profile", reasonOf(error));
  }

  log.info("undertones.migrated", { artistId, added: result.added, alreadyThere: result.alreadyThere, addressesFilledIn: result.addressesFilledIn, filledIn: result.filledIn, failed: result.failed.length });
  return result;
}

/**
 * Give a News post its links' addresses where an earlier run, from before
 * Band CMS had links, left only their words. The live body and the Draft are
 * each changed only while their text is still exactly what that run wrote,
 * so nothing an Editor has changed since is undone.
 */
async function fillInLinks(db: Db, item: PlannedNews): Promise<"filled in" | "changed since" | "nothing to do"> {
  if (item.input.body === item.bodyWithoutLinks) return "nothing to do";
  const [post] = await db.select({ body: newsPosts.body, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.id, item.id));
  if (!post) return "nothing to do";
  const wordsOnly = blocksFromText(item.bodyWithoutLinks);
  const linked = richTextFromInput(item.input.body, "body");
  const changes: { body?: RichTextBlock[]; draft?: typeof post.draft } = {};
  if (isDeepStrictEqual(post.body, wordsOnly)) changes.body = linked;
  if (post.draft && isDeepStrictEqual(post.draft.body, wordsOnly)) changes.draft = { ...post.draft, body: linked };
  if (Object.keys(changes).length) {
    await db.update(newsPosts).set(changes).where(eq(newsPosts.id, item.id));
    return "filled in";
  }
  return isDeepStrictEqual(post.body, linked) ? "nothing to do" : "changed since";
}

/**
 * Fill in, on items an earlier run carried, the fields Band CMS gained since
 * (#83): News post authors, Photo gallery descriptions and video dates, each
 * only where still empty, live and in the Draft alike. And place the galleries
 * in the old site's order, unless Editors have placed any of that kind.
 */
async function fillInEmptyFields(db: Db, artistId: string, plan: MigrationPlan, filled: MigrationResult["filledIn"]) {
  for (const item of plan.news.filter((n) => n.input.author)) {
    const [post] = await db.select({ author: newsPosts.author, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.id, item.id));
    if (!post) continue;
    const author = item.input.author.trim();
    const changes = {
      ...(post.author ? {} : { author }),
      ...(post.draft && !post.draft.author ? { draft: { ...post.draft, author } } : {}),
    };
    if (!Object.keys(changes).length) continue;
    await db.update(newsPosts).set(changes).where(eq(newsPosts.id, item.id));
    filled.authors += 1;
  }

  for (const item of plan.photoGalleries.filter((g) => g.input.description)) {
    const [gallery] = await db.select({ description: photoGalleries.description, draft: photoGalleries.draft }).from(photoGalleries).where(eq(photoGalleries.id, item.id));
    if (!gallery) continue;
    const description = item.input.description.trim();
    const changes = {
      ...(gallery.description ? {} : { description }),
      ...(gallery.draft && !gallery.draft.description ? { draft: { ...gallery.draft, description } } : {}),
    };
    if (!Object.keys(changes).length) continue;
    await db.update(photoGalleries).set(changes).where(eq(photoGalleries.id, item.id));
    filled.descriptions += 1;
  }

  for (const item of plan.videoGalleries) {
    const dates = new Map(item.input.videos.filter((v) => v.date).map((v) => [`${v.source}:${v.ref}`, v.date!]));
    if (!dates.size) continue;
    const [gallery] = await db.select({ videos: videoGalleries.videos, draft: videoGalleries.draft }).from(videoGalleries).where(eq(videoGalleries.id, item.id));
    if (!gallery) continue;
    let count = 0;
    const dated = (videos: GalleryVideo[]) =>
      videos.map((v) => {
        const date = dates.get(`${v.source}:${v.ref}`);
        if (v.date || !date) return v;
        count += 1;
        return { ...v, date };
      });
    const videos = dated(gallery.videos);
    const datedLive = count;
    const draft = gallery.draft ? { ...gallery.draft, videos: dated(gallery.draft.videos) } : null;
    if (!count) continue;
    await db.update(videoGalleries).set({ videos, draft }).where(eq(videoGalleries.id, item.id));
    // Videos dated in the live gallery; a Draft's copies of them are not counted again.
    filled.videoDates += datedLive;
  }

  for (const [table, items] of [
    [photoGalleries, plan.photoGalleries],
    [videoGalleries, plan.videoGalleries],
  ] as const) {
    const placed = await db.select({ id: table.id }).from(table).where(and(eq(table.artistId, artistId), isNotNull(table.listPosition))).limit(1);
    if (placed.length) continue;
    for (const [i, item] of items.entries()) {
      const updated = await db.update(table).set({ listPosition: i + 1 }).where(eq(table.id, item.id)).returning({ id: table.id });
      filled.galleryOrder += updated.length;
    }
  }
}

/**
 * Fill the Artist profile's social links and press photos where they are still
 * empty, so a profile Staff have started keeps what they wrote. Press photos
 * are the old ones now in the media library with alt text, as the profile's
 * form requires (WCAG 1.1.1).
 */
async function addToProfile(db: Db, artistId: string, planned: MigrationPlan["profile"], result: MigrationResult) {
  const [profile] = await db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artistId));
  const found = await loadArtistMedia(db, artistId, planned.pressPhotos);
  const pressPhotos = planned.pressPhotos.filter((id) => found.get(id)?.kind === "image" && !needsAltText(found.get(id)!));
  const socialLinks = planned.socialLinks.filter((url) => isLink(url)).map((url) => ({ label: socialLinkLabel(url), url }));
  const changes = {
    ...(profile?.socialLinks.length || !socialLinks.length ? {} : { socialLinks }),
    ...(profile?.pressPhotos.length || !pressPhotos.length ? {} : { pressPhotos }),
  };
  if (!Object.keys(changes).length) {
    result.alreadyThere.profile += 1;
    return;
  }
  if (profile) await db.update(artistProfiles).set({ ...changes, updatedAt: new Date() }).where(eq(artistProfiles.artistId, artistId));
  else await db.insert(artistProfiles).values({ artistId, ...changes });
  result.added.profile += 1;
}

/** Add one old file to the media library under the planned id, as an upload would: images get resized WebP copies. */
async function addMedia(db: Db, artistId: string, item: PlannedMedia, { storage, readMediaFile }: LoadOptions) {
  const bytes = await readMediaFile(item.filename);
  if (!bytes) throw new Error("file not found");
  const inspected = await inspectUpload(bytes);
  if (!inspected.ok) throw new Error(`file ${inspected.reason}`);
  if (bytes.length > MEDIA_SIZE_LIMITS[inspected.kind]) throw new Error("file too large");
  await storage.put(mediaKeys.original(artistId, item.id), bytes);
  try {
    const variants =
      inspected.kind === "image" ? await storeImageVariants(storage, artistId, item.id, bytes, inspected.width!, () => new Error("image unreadable")) : [];
    const filename = cleanFilename(item.filename);
    await db.insert(media).values({
      id: item.id,
      artistId,
      kind: inspected.kind,
      title: titleFromFilename(filename),
      filename,
      contentType: inspected.contentType,
      size: bytes.length,
      width: inspected.width ?? null,
      height: inspected.height ?? null,
      altText: inspected.kind === "image" ? item.altText || null : null,
      variants,
    });
  } catch (error) {
    await storage.deleteFolder(mediaKeys.folder(artistId, item.id));
    throw error;
  }
}
