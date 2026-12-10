import { and, desc, eq, isNotNull, lte, sql } from "drizzle-orm";
import { withTag } from "./filters";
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
  body: RichTextBlock[];
  coverImage: string | null;
  tags: string[];
  publishedAt: Date;
};

type Reader = Pick<Db, "select">;

function live(artistId: string, now: Date) {
  return and(eq(newsPosts.artistId, artistId), isNotNull(newsPosts.publishedAt), lte(newsPosts.publishedAt, now));
}

const columns = {
  id: newsPosts.id,
  slug: newsPosts.slug,
  title: newsPosts.title,
  summary: newsPosts.summary,
  body: newsPosts.body,
  coverImage: newsPosts.coverImage,
  tags: newsPosts.tags,
  publishedAt: newsPosts.publishedAt,
};

function asSitePost(row: { [K in keyof typeof columns]: unknown }): SiteNewsPost {
  return row as SiteNewsPost;
}

/** One page of the Artist's live news, newest first, optionally only posts with `tag`; and how many there are in all. */
export async function liveNews(db: Reader, artistId: string, query: { now: Date; tag?: string; limit: number; offset?: number }) {
  const where = and(live(artistId, query.now), withTag(newsPosts.tags, query.tag));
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

/** The Artist's live post with this URL name, if any. */
export async function liveNewsPost(db: Reader, artistId: string, slug: string, now: Date) {
  const [row] = await db
    .select(columns)
    .from(newsPosts)
    .where(and(live(artistId, now), eq(newsPosts.slug, slug)));
  return row ? asSitePost(row) : null;
}

/**
 * A post to fill a news Detail layout's preview: the newest live one, else a
 * made-up example, so a Designer can build the layout before anything is
 * published. Never an unpublished or scheduled post: preview links can be
 * passed on, and those must not show before their time.
 */
export async function sampleNewsPost(db: Reader, artistId: string, now: Date): Promise<SiteNewsPost> {
  const { posts } = await liveNews(db, artistId, { now, limit: 1 });
  return posts[0] ?? EXAMPLE_POST(now);
}

const EXAMPLE_POST = (now: Date): SiteNewsPost => ({
  id: "00000000-0000-0000-0000-000000000000",
  slug: "example-news-post",
  title: "Example News post",
  summary: "Once a News post is published, the preview shows the newest one here.",
  body: [
    { type: "heading", level: 2, text: "A heading in the text" },
    { type: "paragraph", text: "This is how a News post's text will look on this Site." },
  ],
  coverImage: null,
  tags: ["example"],
  publishedAt: now,
});
