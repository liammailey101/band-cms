import { NEWS_RULES, requirePublishable, needsAttention } from "./publish-rules";
import { and, eq, ne, sql } from "drizzle-orm";
import type { ListFilter } from "../admin/lists/list-filter";
import { contentOrder, contentStatusWhere } from "./content-list";
import { searchWhere } from "../db/like";
import { checkFields, need } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { rememberOldSlug } from "./old-slugs";
import { normaliseTag } from "./tags";
import { contentArtist } from "./content-artist";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { newsPosts, type NewsPostDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { clearApproval, withdrawPendingApproval } from "./approval-records";
import { isUuid } from "../admin/uuid";
import { richTextFromInput } from "./rich-text-input";
import { WorkspaceError } from "../admin/workspace-error";
import { loadArtistMedia } from "../media/media";
import { log } from "../observability/log";
import { firstFreeSlug, lockArtistForSlugs, slugify, slugsInUse } from "./slugs";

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
  /** Who wrote it; "" for no one named. */
  author: string;
};

/** A post's tags as Staff see them: its Draft's, if it has one, else the live ones. */
const SHOWN_TAGS = sql`case when ${newsPosts.draft} is null then ${newsPosts.tags} else array(select jsonb_array_elements_text(${newsPosts.draft}->'tags')) end`;

const MAX_TAGS = 10;
/** The longest News tag. */
export const MAX_NEWS_TAG = 40;
const MAX_TAG = MAX_NEWS_TAG;

/**
 * The tags on the Artist's News posts (live or in a Draft), most used first, for the tag field's
 * suggestions. Only for Staff who can edit the Artist's Content.
 */
export async function newsTagCounts(db: Db, actor: Actor, artistId: string): Promise<{ name: string; count: number }[]> {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const result = await db.execute<{ name: string; count: number }>(
    sql`select tag as name, count(*)::int as count from ${newsPosts}, unnest(${SHOWN_TAGS}) as tag where ${newsPosts.artistId} = ${artistId} group by tag order by count(*) desc, tag`,
  );
  return result.rows;
}

/** The Artist's News posts, newest first (by their date, or when started for those never published), as the filter bar asks. */
export async function listNewsPosts(db: Db, actor: Actor, artistId: string, options: { now?: Date; page?: PageRequest; filter?: ListFilter } = {}) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const now = options.now ?? new Date();
  const filter = options.filter ?? {};
  const shownTitle = sql`coalesce(${newsPosts.draft}->>'title', ${newsPosts.title})`;
  if (filter.status === "attention") await attention.refresh(db, artistId);
  const where = and(
    eq(newsPosts.artistId, artistId),
    searchWhere(filter.q, shownTitle),
    contentStatusWhere(newsPosts, "news", filter.status, { now }),
    filter.tag ? sql`${filter.tag.toLowerCase()} = any(${SHOWN_TAGS})` : undefined,
  );
  const order = contentOrder(filter.sort, { date: sql`coalesce(${newsPosts.publishedAt}, ${newsPosts.createdAt})`, title: shownTitle, id: newsPosts.id });
  return fetchPage(
    options.page,
    () => countRows(db, newsPosts, where),
    async (limit, offset) => {
      const rows = await limited(
        db
          .select()
          .from(newsPosts)
          .where(where)
          .orderBy(...order)
          .$dynamic(),
        limit,
        offset,
      );
      return rows.map((row) => ({
        id: row.id,
        title: row.draft?.title ?? row.title,
        status: newsStatus(row, now),
        publishedAt: row.publishedAt,
        madeByAi: row.madeByAi,
      }));
    },
  );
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
    await lockArtistForSlugs(tx, artistId);
    const slug = await freeSlug(tx, artistId, slugFromTitle(title));
    const draft: NewsPostDraft = { slug, title, summary: "", body: [], coverImage: null, tags: [], author: "" };
    const [created] = await tx
      .insert(newsPosts)
      .values({ artistId, slug, title, draft, createdBy: actor.id })
      .returning({ id: newsPosts.id });
    return created;
  });
  log.info("news.created", { artistId, newsPostId: post.id });
  return post;
}

/**
 * Add a whole News post at once, as a Draft: how a spreadsheet import adds
 * them. A URL name left empty is made from the title, clear of the others.
 */
export async function createNewsPostFrom(db: Db, actor: Actor, artistId: string, input: NewsDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const fields = await newsFieldsFromInput(db, artistId, input);
  const slugTyped = input.slug.trim() !== "";
  const post = await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const rows = await tx.select({ slug: newsPosts.slug, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.artistId, artistId));
    const used = slugsInUse(rows);
    if (slugTyped && used.has(fields.slug)) throw new WorkspaceError("slug-taken", "slug");
    const slug = slugTyped ? fields.slug : firstFreeSlug(used, fields.slug);
    const [created] = await tx
      .insert(newsPosts)
      .values({ artistId, slug, title: fields.title, draft: { ...fields, slug }, createdBy: actor.id })
      .returning({ id: newsPosts.id });
    return created;
  });
  log.info("news.created", { artistId, newsPostId: post.id });
  return post;
}

/**
 * Start News posts the AI site creator wrote in a Design step (#214): each a
 * Draft only, marked as made by AI, named clear of the Artist's other posts.
 * The creator never changes existing posts. Owners and Designers run Design
 * sessions, and the creator may add Content as Drafts in them (Release 3
 * decisions), so this needs no right to edit Content: a Designer can't open
 * these, and nothing goes live until an Editor or owner checks and publishes
 * it. Run inside the step's transaction; the caller logs `news.created` once
 * it commits.
 */
export async function startAiNewsDrafts(tx: Tx, artistId: string, createdBy: string, posts: NewsPostDraft[]) {
  if (posts.length === 0) return [];
  await lockArtistForSlugs(tx, artistId);
  const rows = await tx.select({ slug: newsPosts.slug, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.artistId, artistId));
  const used = slugsInUse(rows);
  const ids: string[] = [];
  for (const post of posts) {
    const slug = firstFreeSlug(used, post.slug || slugFromTitle(post.title));
    used.add(slug);
    const [created] = await tx
      .insert(newsPosts)
      .values({ artistId, slug, title: post.title, draft: { ...post, slug }, createdBy, madeByAi: true })
      .returning({ id: newsPosts.id });
    ids.push(created.id);
  }
  return ids;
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
    madeByAi: row.madeByAi,
  };
}

/**
 * Save the form to the post's Draft. A post never published has nothing
 * live, so its URL name and title follow the Draft: that keeps URL names
 * unique among everything an Editor might publish.
 */
export async function saveNewsDraft(db: Db, actor: Actor, artistId: string, postId: string, input: NewsDraftInput) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const draft = await newsFieldsFromInput(db, artistId, input);
  await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const row = await lockPost(tx, artistId, postId);
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    const unpublished = row.publishedAt ? {} : { slug: draft.slug, title: draft.title };
    await tx.update(newsPosts).set({ draft, ...unpublished }).where(eq(newsPosts.id, row.id));
    await withdrawPendingApproval(tx, "news", row.id);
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
  await requireOnArtist(db, actor, artistId, "publish-content");
  const published = await withSlugConflictsRefused(db, async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    const row = await lockPost(tx, artistId, postId);
    const draft = row.draft ?? liveDraft(row);
    if (!row.draft && row.publishedAt && !options.goLiveAt) throw new WorkspaceError("nothing-to-publish");
    await requirePublishable(tx, artistId, NEWS_RULES, draft);
    await requireSlugFree(tx, artistId, draft.slug, row.id);
    // The form shows times to the minute: the same minute sent back keeps the exact time, and so the order of posts.
    const unchanged = options.goLiveAt && row.publishedAt && sameMinute(options.goLiveAt, row.publishedAt);
    const publishedAt = (unchanged ? row.publishedAt : options.goLiveAt) ?? row.publishedAt ?? options.now ?? new Date();
    await rememberOldSlug(tx, { artistId, contentType: "news", itemId: row.id, liveSlug: row.publishedAt && row.publishedAt <= (options.now ?? new Date()) ? row.slug : null, newSlug: draft.slug });
    await tx
      .update(newsPosts)
      .set({
        slug: draft.slug,
        title: draft.title,
        summary: draft.summary,
        body: draft.body,
        coverImage: draft.coverImage,
        tags: draft.tags,
        // Drafts saved before authors existed keep the live author.
        author: draft.author ?? row.author,
        publishedAt,
        draft: null,
      })
      .where(eq(newsPosts.id, row.id));
    await clearApproval(tx, "news", row.id);
    return { publishedAt };
  });
  const now = options.now ?? new Date();
  log.info("news.published", { artistId, newsPostId: postId, scheduled: published.publishedAt > now });
  return published;
}

/** Take a post off every Site. What it said is kept as its Draft, to edit and publish again. */
export async function unpublishNewsPost(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "publish-content");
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
  await db.transaction(async (tx) => {
    await tx.update(newsPosts).set({ draft: null }).where(eq(newsPosts.id, row.id));
    await clearApproval(tx, "news", row.id);
  });
  log.info("news.draft_discarded", { artistId, newsPostId: postId });
}

/** Delete a post for good, from every Site. Deleting a live one takes the right to publish; a Draft never published, only the right to edit. */
export async function deleteNewsPost(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "edit-content");
  const row = await postOf(db, artistId, postId);
  if (row.publishedAt) await requireOnArtist(db, actor, artistId, "publish-content");
  await db.transaction(async (tx) => {
    await tx.delete(newsPosts).where(eq(newsPosts.id, row.id));
    await clearApproval(tx, "news", row.id);
  });
  log.info("news.deleted", { artistId, newsPostId: postId });
}

/** "New album: 'Dig Yourself Deep'!" → "new-album-dig-yourself-deep". */
export function slugFromTitle(title: string) {
  return slugify(title, "post");
}

/** Tags as typed, comma-separated → lower case, trimmed, without repeats. */
export function tagsFromText(text: string): string[] {
  const tags = [...new Set(text.split(",").map(normaliseTag).filter(Boolean))];
  if (tags.length > MAX_TAGS || tags.some((t) => t.length > MAX_TAG)) throw new WorkspaceError("tags-invalid", "tags");
  return tags;
}

/** The form's values, checked: as saving a Draft does, and as an import checks each row. */
export async function newsFieldsFromInput(db: Pick<Db, "select">, artistId: string, input: NewsDraftInput): Promise<NewsPostDraft> {
  const coverImage = input.coverImage.trim() || null;
  // Only the Artist's own images: anything else would never show on its Sites.
  const cover = coverImage && isUuid(coverImage) ? (await loadArtistMedia(db, artistId, [coverImage])).get(coverImage) : undefined;
  // Every field is checked, so a refused form lists all its problems at once.
  const fields = checkFields({
    title: () => requireTitle(input.title),
    slug: () => need(CHECKS.slug(input.slug), "slug"),
    summary: () => need(CHECKS.summary(input.summary), "summary"),
    body: () => richTextFromInput(input.body, "body"),
    coverImage: () => {
      if (coverImage && cover?.kind !== "image") throw new WorkspaceError("media-not-found", "coverImage");
      return coverImage;
    },
    tags: () => tagsFromText(input.tags),
    author: () => need(CHECKS.optionalName(input.author), "author", { "name-too-long": "author-too-long" }),
  });
  return { ...fields, slug: fields.slug || slugFromTitle(fields.title) };
}

function liveDraft(row: NewsPostRow): NewsPostDraft {
  return {
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    body: row.body,
    coverImage: row.coverImage,
    tags: row.tags,
    author: row.author,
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

/** No other post of the Artist may use this URL name, live or in its Draft. */
async function requireSlugFree(tx: Tx, artistId: string, slug: string, exceptPostId: string) {
  const others = await tx
    .select({ slug: newsPosts.slug, draft: newsPosts.draft })
    .from(newsPosts)
    .where(and(eq(newsPosts.artistId, artistId), ne(newsPosts.id, exceptPostId)));
  if (slugsInUse(others).has(slug)) throw new WorkspaceError("slug-taken", "slug");
}

async function freeSlug(tx: Tx, artistId: string, wanted: string) {
  const rows = await tx.select({ slug: newsPosts.slug, draft: newsPosts.draft }).from(newsPosts).where(eq(newsPosts.artistId, artistId));
  return firstFreeSlug(slugsInUse(rows), wanted);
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
  return need(CHECKS.title(raw), "title");
}

/** The Artist whose news this is, for those who may write it. */
export const newsArtist = contentArtist;

/** Live news that break the publish rules: shown as Needs attention (#121). */
const attention = needsAttention("news", newsPosts, NEWS_RULES, liveDraft);

/** Finds live items that need attention (#121): `among` (what each lacks, by id) and `refresh` (before the status filter). */
export const newsNeedingAttention = attention;
