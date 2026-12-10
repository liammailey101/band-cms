import { and, desc, eq, ne, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { artists, newsPosts, type NewsPostDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { richTextBlocksSchema } from "../components/rich-text";
import { blocksFromText } from "../components/rich-text-format";
import { loadArtistMedia, needsAltText } from "../media/media";
import { log } from "../observability/log";

/**
 * News posts (CONTEXT.md: Content), written by Editors and owners for an
 * Artist and shown on every Site of that Artist that shows news (ADR 0001).
 * As with Pages, every change goes to a Draft that no visitor sees until it
 * is published. Publishing with a time in the future schedules the post: the
 * Sites' queries only show posts whose time has come, so nothing has to run
 * to release it.
 *
 * This is the pattern later Content types (releases, gigs...) follow.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type NewsPostRow = typeof newsPosts.$inferSelect;

/** Where a post stands: never published, waiting for its time, or live (with or without unpublished changes). */
export type NewsStatus = "draft" | "scheduled" | "published" | "changed";

export type NewsDraftInput = {
  title: string;
  slug: string;
  summary: string;
  /** Rich text as typed (src/components/rich-text-format.ts). */
  body: string;
  coverImage: string;
  /** Comma-separated. */
  tags: string;
};

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SLUG = 80;
const MAX_TAGS = 10;
const MAX_TAG = 40;

/** The Artist's News posts, newest first (by their date, or when started for those never published). */
export async function listNewsPosts(db: Db, actor: Actor, artistId: string, options: { now?: Date } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const rows = await db
    .select()
    .from(newsPosts)
    .where(eq(newsPosts.artistId, artistId))
    .orderBy(desc(sql`coalesce(${newsPosts.publishedAt}, ${newsPosts.createdAt})`), desc(newsPosts.id))
    .limit(1000);
  const now = options.now ?? new Date();
  return rows.map((row) => ({
    id: row.id,
    title: row.draft?.title ?? row.title,
    status: newsStatus(row, now),
    publishedAt: row.publishedAt,
  }));
}

export function newsStatus(row: Pick<NewsPostRow, "publishedAt" | "draft">, now: Date): NewsStatus {
  if (!row.publishedAt) return "draft";
  if (row.publishedAt > now) return "scheduled";
  return row.draft ? "changed" : "published";
}

/** Start a News post: a Draft only, named after its title. */
export async function createNewsPost(db: Db, actor: Actor, artistId: string, input: { title: string }) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const title = requireTitle(input.title);
  const post = await withSlugConflictsRefused(db, async (tx) => {
    await lockArtist(tx, artistId);
    const slug = await freeSlug(tx, artistId, slugFromTitle(title));
    const draft: NewsPostDraft = { slug, title, summary: "", body: [], coverImage: null, tags: [] };
    const [created] = await tx
      .insert(newsPosts)
      .values({ artistId, slug, title, draft, createdBy: actor.id })
      .returning({ id: newsPosts.id });
    return created;
  });
  log.info("news.created", { artistId, newsPostId: post.id });
  return post;
}

/** A post as its editor sees it: the Draft if there is one, else the live post. */
export async function editableNewsPost(db: Db, actor: Actor, artistId: string, postId: string, options: { now?: Date } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await postOf(db, artistId, postId);
  return {
    id: row.id,
    artistId: row.artistId,
    draft: row.draft ?? liveDraft(row),
    hasDraft: row.draft !== null,
    status: newsStatus(row, options.now ?? new Date()),
    publishedAt: row.publishedAt,
  };
}

/**
 * Save the form to the post's Draft. A post never published has nothing
 * live, so its URL name and title follow the Draft: that keeps URL names
 * unique among everything an Editor might publish.
 */
export async function saveNewsDraft(db: Db, actor: Actor, artistId: string, postId: string, input: NewsDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const draft = await draftFromInput(db, artistId, input);
  await withSlugConflictsRefused(db, async (tx) => {
    await lockArtist(tx, artistId);
    const row = await lockPost(tx, artistId, postId);
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    const unpublished = row.publishedAt ? {} : { slug: draft.slug, title: draft.title };
    await tx.update(newsPosts).set({ draft, ...unpublished }).where(eq(newsPosts.id, row.id));
  });
  log.info("news.draft_saved", { artistId, newsPostId: postId });
}

/**
 * Make the post's Draft live on every Site of the Artist that shows news.
 * `goLiveAt` sets its date: in the future it is scheduled, in the past it is
 * back-dated (as when moving old news across). Without one, a post keeps the
 * date it already has, or goes live now. Refused while its cover image has no
 * alt text (WCAG 1.1.1).
 */
export async function publishNewsPost(
  db: Db,
  actor: Actor,
  artistId: string,
  postId: string,
  options: { goLiveAt?: Date | null; now?: Date } = {},
) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const published = await withSlugConflictsRefused(db, async (tx) => {
    await lockArtist(tx, artistId);
    const row = await lockPost(tx, artistId, postId);
    const draft = row.draft ?? liveDraft(row);
    if (!row.draft && row.publishedAt && !options.goLiveAt) throw new WorkspaceError("nothing-to-publish");
    if (draft.coverImage) {
      const cover = (await loadArtistMedia(tx, artistId, [draft.coverImage])).get(draft.coverImage);
      if (cover && needsAltText(cover)) throw new WorkspaceError("image-needs-alt");
    }
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    // The form shows times to the minute: the same minute sent back keeps the exact time, and so the order of posts.
    const unchanged = options.goLiveAt && row.publishedAt && sameMinute(options.goLiveAt, row.publishedAt);
    const publishedAt = (unchanged ? row.publishedAt : options.goLiveAt) ?? row.publishedAt ?? options.now ?? new Date();
    await tx
      .update(newsPosts)
      .set({
        slug: draft.slug,
        title: draft.title,
        summary: draft.summary,
        body: draft.body,
        coverImage: draft.coverImage,
        tags: draft.tags,
        publishedAt,
        draft: null,
      })
      .where(eq(newsPosts.id, row.id));
    return { publishedAt };
  });
  const now = options.now ?? new Date();
  log.info("news.published", { artistId, newsPostId: postId, scheduled: published.publishedAt > now });
  return published;
}

/** Take a post off every Site. What it said is kept as its Draft, to edit and publish again. */
export async function unpublishNewsPost(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  await db.transaction(async (tx) => {
    const row = await lockPost(tx, artistId, postId);
    if (!row.publishedAt) return;
    await tx
      .update(newsPosts)
      .set({ publishedAt: null, draft: row.draft ?? liveDraft(row), ...(row.draft ? { slug: row.draft.slug, title: row.draft.title } : {}) })
      .where(eq(newsPosts.id, row.id));
  });
  log.info("news.unpublished", { artistId, newsPostId: postId });
}

/** Throw away a live post's unpublished changes. A post never published has nothing to go back to, so keeps its Draft. */
export async function discardNewsDraft(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await postOf(db, artistId, postId);
  if (!row.publishedAt || !row.draft) return;
  await db.update(newsPosts).set({ draft: null }).where(eq(newsPosts.id, row.id));
  log.info("news.draft_discarded", { artistId, newsPostId: postId });
}

/** Delete a post for good, from every Site. */
export async function deleteNewsPost(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await postOf(db, artistId, postId);
  await db.delete(newsPosts).where(eq(newsPosts.id, row.id));
  log.info("news.deleted", { artistId, newsPostId: postId });
}

/** "New album: 'Dig Yourself Deep'!" → "new-album-dig-yourself-deep". */
export function slugFromTitle(title: string) {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_SLUG)
    .replace(/-+$/, "");
  return slug || "post";
}

/** Tags as typed, comma-separated → lower case, trimmed, without repeats. */
export function tagsFromText(text: string): string[] {
  const tags = [...new Set(text.split(",").map((t) => t.trim().replace(/\s+/g, " ").toLowerCase()).filter(Boolean))];
  if (tags.length > MAX_TAGS || tags.some((t) => t.length > MAX_TAG)) throw new WorkspaceError("tags-invalid", "tags");
  return tags;
}

async function draftFromInput(db: Db, artistId: string, input: NewsDraftInput): Promise<NewsPostDraft> {
  const title = requireTitle(input.title);
  const slug = input.slug.trim() ? input.slug.trim().toLowerCase() : slugFromTitle(title);
  if (!SLUG.test(slug) || slug.length > MAX_SLUG) throw new WorkspaceError("slug-invalid", "slug");
  const summary = input.summary.trim();
  if (summary.length > 300) throw new WorkspaceError("summary-too-long", "summary");
  const body = richTextBlocksSchema.safeParse(blocksFromText(input.body));
  if (!body.success) throw new WorkspaceError("body-too-long", "body");
  const coverImage = input.coverImage.trim() || null;
  if (coverImage) {
    // Only the Artist's own images: anything else would never show on its Sites.
    const found = isUuid(coverImage) ? (await loadArtistMedia(db, artistId, [coverImage])).get(coverImage) : undefined;
    if (!found || found.kind !== "image") throw new WorkspaceError("media-not-found", "coverImage");
  }
  return { slug, title, summary, body: body.data, coverImage, tags: tagsFromText(input.tags) };
}

function liveDraft(row: NewsPostRow): NewsPostDraft {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    body: row.body,
    coverImage: row.coverImage,
    tags: row.tags,
  };
}

/** The Artist's post; only ever reached through its own Artist. */
async function postOf(db: Db | Tx, artistId: string, postId: string, options: { lock?: boolean } = {}) {
  if (!isUuid(postId)) throw new WorkspaceError("news-not-found");
  const query = db.select().from(newsPosts).where(and(eq(newsPosts.id, postId), eq(newsPosts.artistId, artistId)));
  const [row] = options.lock ? await query.for("update") : await query;
  if (!row) throw new WorkspaceError("news-not-found");
  return row;
}

function lockPost(tx: Tx, artistId: string, postId: string) {
  return postOf(tx, artistId, postId, { lock: true });
}

function sameMinute(a: Date, b: Date) {
  return Math.floor(a.getTime() / 60_000) === Math.floor(b.getTime() / 60_000);
}

/** URL name changes for one Artist happen one at a time, so two Drafts can't claim the same one at once. */
async function lockArtist(tx: Tx, artistId: string) {
  await tx.select({ id: artists.id }).from(artists).where(eq(artists.id, artistId)).for("update");
}

/** No other post of the Artist may use this URL name, live or in its Draft. */
async function requireSlugFree(tx: Tx, artistId: string, slug: string, exceptPostId: string) {
  const others = await tx
    .select({ slug: newsPosts.slug, draft: newsPosts.draft })
    .from(newsPosts)
    .where(and(eq(newsPosts.artistId, artistId), ne(newsPosts.id, exceptPostId)));
  if (others.some((p) => p.slug === slug || p.draft?.slug === slug)) throw new WorkspaceError("slug-taken", "slug");
}

/** `wanted`, or `wanted-2`, `wanted-3`... whichever no post of the Artist uses yet. */
async function freeSlug(tx: Tx, artistId: string, wanted: string) {
  const rows = await tx.select({ slug: newsPosts.slug, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.artistId, artistId));
  const used = new Set(rows.flatMap((r) => [r.slug, r.draft?.slug].filter(Boolean)));
  if (!used.has(wanted)) return wanted;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, MAX_SLUG - String(n).length - 1)}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

async function withSlugConflictsRefused<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(work);
  } catch (error) {
    if (isUniqueViolation(error, "news_posts_artist_slug_unique")) throw new WorkspaceError("slug-taken", "slug");
    throw error;
  }
}

function requireTitle(raw: string) {
  const title = raw.trim();
  if (!title) throw new WorkspaceError("name-missing", "title");
  if (title.length > 200) throw new WorkspaceError("name-too-long", "title");
  return title;
}

/** The Artist whose news this is, for those who may write it. */
export async function newsArtist(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  if (!artist) throw new WorkspaceError("artist-not-found");
  return artist;
}
