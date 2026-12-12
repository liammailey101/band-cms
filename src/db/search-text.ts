/**
 * What Site search reads from each searchable table (#153), as SQL over the row: its title (ranked
 * highest) and the rest of its text. Stored as a generated `search_doc` column with a GIN index by
 * drizzle/0045 (left out of src/db/schema.ts, so ordinary selects don't fetch it), and read again for
 * result excerpts (src/content/site-search.ts). The public.bc_* functions are in drizzle/0045; a
 * change here needs a migration that remakes the column (src/db/search-text.test.ts checks they agree).
 */
export const SEARCH_TEXT = {
  news_posts: { title: "title", body: "summary || ' ' || public.bc_words(tags) || ' ' || public.bc_rich_text(body)" },
  gigs: {
    title: "venue || case when city <> '' then ', ' || city else '' end",
    body: "country || ' ' || public.bc_words(support_acts) || ' ' || public.bc_words(set_list)",
  },
  releases: {
    title: "title",
    body: "label || ' ' || credits || ' ' || public.bc_json_text(tracks, '$[*].title') || ' ' || public.bc_json_text(personnel, '$[*].name') || ' ' || public.bc_rich_text(story)",
  },
  photo_galleries: { title: "title", body: "public.bc_json_text(photos, '$[*].caption') || ' ' || public.bc_json_text(photos, '$[*].credit')" },
  video_galleries: {
    title: "title",
    body: "description || ' ' || public.bc_json_text(videos, '$[*].title') || ' ' || public.bc_json_text(videos, '$[*].description')",
  },
  songs: { title: "title", body: "writers || ' ' || lyrics || ' ' || public.bc_rich_text(notes)" },
} as const;

export type SearchTable = keyof typeof SEARCH_TEXT;

/** The weighted search document of a table's row: title A, the rest B. */
export function searchDocSql(table: SearchTable) {
  const { title, body } = SEARCH_TEXT[table];
  return `setweight(to_tsvector('english', ${title}), 'A') || setweight(to_tsvector('english', ${body}), 'B')`;
}
