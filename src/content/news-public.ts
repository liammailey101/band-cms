import { and, desc, eq, isNotNull, lte, ne, sql } from "drizzle-orm";
import { withoutTags, withTag } from "./filters";
import { EXAMPLE_ITEM_ID, SAMPLE_PARAGRAPHS, samplePictureId } from "./example-item";
import type { Db } from "../db/client";
import { newsPosts } from "../db/schema";
import type { RichTextBlock } from "../components/rich-text";

/**
 * News as Sites show it: only posts whose time has come, of the Site's own
 * Artist. Every Site of the Artist reads the same posts (ADR 0001).
 */

export type SiteNewsPost = {
  id: string;
  slug: string;
  title: string;
  summary: string;
  /** "" when not given. */
  author: string;
  body: RichTextBlock[];
  coverImage: string | null;
  tags: string[];
  publishedAt: Date;
};

type Reader = Pick<Db, "select">;

function live(artistId: string, now: Date) {
  return and(eq(newsPosts.artistId, artistId), isNotNull(newsPosts.publishedAt), lte(newsPosts.publishedAt, now));
}

/** Which of the Artist's rows its Sites show, for anything that must agree with them (such as Sample content). */
export const liveNewsWhere = live;

const columns = {
  id: newsPosts.id,
  slug: newsPosts.slug,
  title: newsPosts.title,
  summary: newsPosts.summary,
  author: newsPosts.author,
  body: newsPosts.body,
  coverImage: newsPosts.coverImage,
  tags: newsPosts.tags,
  publishedAt: newsPosts.publishedAt,
};

function asSitePost(row: { [K in keyof typeof columns]: unknown }): SiteNewsPost {
  return row as SiteNewsPost;
}

/** One page of the Artist's live news, newest first, optionally only posts with `tag`, less any `leaveOutPost`; and how many there are in all. */
export async function liveNews(
  db: Reader,
  artistId: string,
  query: { now: Date; tag?: string; leaveOut?: readonly string[]; leaveOutPost?: string | null; limit: number; offset?: number },
) {
  const where = and(
    live(artistId, query.now),
    withTag(newsPosts.tags, query.tag),
    withoutTags(newsPosts.tags, query.leaveOut ?? []),
    query.leaveOutPost ? ne(newsPosts.id, query.leaveOutPost) : undefined,
  );
  const [rows, [{ total }]] = await Promise.all([
    db
      .select(columns)
      .from(newsPosts)
      .where(where)
      .orderBy(desc(newsPosts.publishedAt), desc(newsPosts.id))
      .limit(query.limit)
      .offset(query.offset ?? 0),
    db.select({ total: sql<number>`count(*)::int` }).from(newsPosts).where(where),
  ]);
  return { posts: rows.map(asSitePost), total };
}

/** The Artist's live post with this URL name (at its address) or id (chosen in a Component's settings), if any. */
export async function liveNewsPost(db: Reader, artistId: string, by: { slug: string } | { id: string }, now: Date) {
  const which = "slug" in by ? eq(newsPosts.slug, by.slug) : eq(newsPosts.id, by.id);
  const [row] = await db
    .select(columns)
    .from(newsPosts)
    .where(and(live(artistId, now), which));
  return row ? asSitePost(row) : null;
}

/**
 * A post to fill a news Detail layout's preview (one with the layout's tag, for a tagged layout; for the main one, one no tagged layout takes): the newest live one, else a
 * made-up example, so a Designer can build the layout before anything is
 * published. Never an unpublished or scheduled post: preview links can be
 * passed on, and those must not show before their time.
 */
export async function sampleNewsPost(
  db: Reader,
  artistId: string,
  now: Date,
  which: { tag?: string; leaveOut?: string[] } = {},
): Promise<SiteNewsPost> {
  const { posts } = await liveNews(db, artistId, { now, tag: which.tag, leaveOut: which.leaveOut, limit: 1 });
  const example = EXAMPLE_POST(now);
  return posts[0] ?? (which.tag ? { ...example, tags: [which.tag] } : example);
}

const EXAMPLE_POST = (now: Date): SiteNewsPost => ({
  id: EXAMPLE_ITEM_ID,
  slug: "example-news-post",
  title: "Example News post",
  summary: "Once a News post is published, the preview shows the newest one here.",
  author: "",
  body: [
    { type: "heading", level: 2, text: "A heading in the text" },
    { type: "paragraph", text: "This is how a News post's text will look on this Site." },
    ...SAMPLE_PARAGRAPHS.map((text) => ({ type: "paragraph" as const, text })),
  ],
  coverImage: samplePictureId(0),
  tags: ["example"],
  publishedAt: now,
});

/**
 * The post as its Draft would show it, for a private preview of that item (#255): the live post with the
 * Draft's changes, dated now if never published. Null if the Artist has no such post.
 */
export async function draftNewsPost(db: Reader, artistId: string, id: string, now: Date): Promise<SiteNewsPost | null> {
  const [row] = await db.select({ ...columns, draft: newsPosts.draft }).from(newsPosts).where(and(eq(newsPosts.artistId, artistId), eq(newsPosts.id, id)));
  if (!row) return null;
  const { draft, ...live } = row;
  return asSitePost({ ...live, ...draft, publishedAt: live.publishedAt ?? now });
}
