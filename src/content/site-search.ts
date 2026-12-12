import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { SEARCH_TEXT, type SearchTable } from "../db/search-text";

/**
 * Site search (#17): the published Content of one Artist (ADR 0001) that
 * matches what a visitor typed, best match first, using Postgres full-text
 * search with English word forms ("touring" finds "tour"). Only live items
 * count: published, and for News posts, past their go-live time.
 */

/** One matching item. `excerpt` is a short piece of its text with the matched words marked (see `excerptParts`). */
export type SearchHit = {
  type: ContentType;
  id: string;
  slug: string;
  title: string;
  /** The item's day (Gigs, Releases, galleries) as YYYY-MM-DD, a News post's go-live time, or null for a Song, which has no date. */
  date: string | Date | null;
  /** A News post's tags, which can give it its own Detail layout; empty for other types. */
  tags: string[];
  excerpt: string;
};

export type SearchResults = { hits: SearchHit[]; total: number };

/** The longest search a visitor can type; anything longer is cut. */
export const MAX_SEARCH_LENGTH = 200;

/** Marks around matched words in an excerpt: control characters, which never occur in Content, so no text is ever read as markup. */
const START = "\u0001";
const STOP = "\u0002";

/** Rich text from a JSON column as words, for the Artist's profile (the same reading as stored search documents: drizzle/0045 bc_rich_text). */
function richText(column: SQL) {
  return sql`bc_rich_text(${column})`;
}

/** For each Content type: its table, live rows' title and date, the text excerpts come from, and its stored search document (#153). */
function sources(artistId: string, now: Date): Record<ContentType, SQL> {
  const row = (type: ContentType, table: SearchTable, date: SQL, live: SQL, tags: SQL = sql`'{}'::text[]`) => sql`
    select ${type}::text as type, id, slug, ${sql.raw(SEARCH_TEXT[table].title)} as title, ${date} as date, ${tags} as tags,
      ${sql.raw(SEARCH_TEXT[table].body)} as body, search_doc as doc
    from ${sql.identifier(table)} where artist_id = ${artistId} and published_at is not null ${live}`;
  return {
    news: row("news", "news_posts", sql`to_char(published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`, sql`and published_at <= ${now}`, sql`tags`),
    gig: row("gig", "gigs", sql`date::text`, sql``),
    release: row("release", "releases", sql`release_date::text`, sql``),
    "photo-gallery": row("photo-gallery", "photo_galleries", sql`date::text`, sql``),
    "video-gallery": row("video-gallery", "video_galleries", sql`date::text`, sql``),
    song: row("song", "songs", sql`null::text`, sql``),
  };
}

/**
 * The Artist's live Content of these types matching `query`, best first
 * (then newest), `limit` from `offset`, with how many match in all. A search
 * with no words to look for (empty, or only words like "the") finds nothing.
 */
export async function searchArtistContent(
  db: Pick<Db, "execute">,
  artistId: string,
  query: string,
  options: { types: ContentType[]; now: Date; limit: number; offset: number },
): Promise<SearchResults> {
  const text = query.trim().slice(0, MAX_SEARCH_LENGTH);
  if (!text || options.types.length === 0) return { hits: [], total: 0 };
  const all = sources(artistId, options.now);
  const union = sql.join(
    options.types.map((type) => all[type]),
    sql` union all `,
  );
  const result = await db.execute<{ type: ContentType; id: string; slug: string; title: string; date: string | null; tags: string[]; excerpt: string; total: string }>(sql`
    with q as (select websearch_to_tsquery('english', ${text}) as query),
    matched as (
      select c.*, ts_rank(c.doc, q.query) as rank, count(*) over () as total
      from (${union}) c, q
      where numnode(q.query) > 0 and c.doc @@ q.query
      order by rank desc, c.date desc nulls last, c.id
      limit ${options.limit} offset ${options.offset}
    )
    select type, id, slug, title, date, tags, total,
      ts_headline('english', body, q.query, ${`StartSel=${START}, StopSel=${STOP}, MaxWords=30, MinWords=12, MaxFragments=1, FragmentDelimiter=" … "`}) as excerpt
    from matched, q
    order by rank desc, date desc nulls last, id`);
  const rows = result.rows;
  return {
    total: rows.length > 0 ? Number(rows[0].total) : options.offset > 0 ? await countOnly(db, union, text) : 0,
    hits: rows.map((r) => ({
      type: r.type,
      id: r.id,
      slug: r.slug,
      title: r.title,
      date: r.type === "news" && r.date ? new Date(r.date) : (r.date ?? null),
      tags: r.tags,
      excerpt: r.excerpt.trim(),
    })),
  };
}

/** How many match, for a page past the last (whose rows are empty, so carry no count). */
async function countOnly(db: Pick<Db, "execute">, union: SQL, text: string) {
  const result = await db.execute<{ total: string }>(sql`
    select count(*) as total from (${union}) c, websearch_to_tsquery('english', ${text}) q
    where numnode(q) > 0 and c.doc @@ q`);
  return Number(result.rows[0]?.total ?? 0);
}

/** An excerpt split into plain text and matched words, to show the matches marked without ever reading the text as markup. */
export function excerptParts(excerpt: string): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  for (const [i, piece] of excerpt.split(START).entries()) {
    if (i === 0) {
      if (piece) parts.push({ text: piece.replaceAll(STOP, ""), match: false });
      continue;
    }
    const [matched, ...rest] = piece.split(STOP);
    if (matched) parts.push({ text: matched, match: true });
    const after = rest.join("");
    if (after) parts.push({ text: after, match: false });
  }
  return parts;
}

/**
 * Whether the Artist itself matches: its name, profile (bios, genre) or
 * Line-up members' names and roles. Shown as one result linking to the
 * Site's about Page, if the search Component names one.
 */
export async function searchArtistProfile(db: Pick<Db, "execute">, artistId: string, query: string): Promise<{ name: string; excerpt: string } | null> {
  const text = query.trim().slice(0, MAX_SEARCH_LENGTH);
  if (!text) return null;
  const result = await db.execute<{ name: string; excerpt: string }>(sql`
    with q as (select websearch_to_tsquery('english', ${text}) as query),
    artist as (
      select a.name,
        coalesce(p.short_bio, '') || ' ' || coalesce(p.genre, '') || ' ' || ${richText(sql`coalesce(p.long_bio, '[]'::jsonb)`)} || ' ' ||
          coalesce((select string_agg(m.name || ' ' || m.role, ' ') from lineup_members m where m.artist_id = a.id), '') as body
      from artists a left join artist_profiles p on p.artist_id = a.id
      where a.id = ${artistId}
    )
    select name, ts_headline('english', body, q.query, ${`StartSel=${START}, StopSel=${STOP}, MaxWords=30, MinWords=12, MaxFragments=1`}) as excerpt
    from artist, q
    where numnode(q.query) > 0
      and (setweight(to_tsvector('english', name), 'A') || setweight(to_tsvector('english', body), 'B')) @@ q.query`);
  const row = result.rows[0];
  return row ? { name: row.name, excerpt: row.excerpt.trim() } : null;
}
