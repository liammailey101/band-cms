/**
 * What Site search reads from each searchable table (#153), as SQL over the row: its title (ranked
 * highest) and the rest of its text. Stored as a generated `search_doc` column with a GIN index
 * (src/db/schema.ts), and read again for result excerpts (src/content/site-search.ts). The bc_*
 * functions are in drizzle/0045.
 */
export const SEARCH_TEXT = {
  news_posts: { title: "title", body: "summary || ' ' || bc_words(tags) || ' ' || bc_rich_text(body)" },
  gigs: {
    title: "venue || case when city <> '' then ', ' || city else '' end",
    body: "country || ' ' || bc_words(support_acts) || ' ' || bc_words(set_list)",
  },
  releases: {
    title: "title",
    body: "label || ' ' || credits || ' ' || bc_json_text(tracks, '$[*].title') || ' ' || bc_json_text(personnel, '$[*].name') || ' ' || bc_rich_text(story)",
  },
  photo_galleries: { title: "title", body: "bc_json_text(photos, '$[*].caption') || ' ' || bc_json_text(photos, '$[*].credit')" },
  video_galleries: {
    title: "title",
    body: "description || ' ' || bc_json_text(videos, '$[*].title') || ' ' || bc_json_text(videos, '$[*].description')",
  },
  songs: { title: "title", body: "writers || ' ' || lyrics || ' ' || bc_rich_text(notes)" },
} as const;

export type SearchTable = keyof typeof SEARCH_TEXT;

/** The weighted search document of a table's row: title A, the rest B. */
export function searchDocSql(table: SearchTable) {
  const { title, body } = SEARCH_TEXT[table];
  return `setweight(to_tsvector('english', ${title}), 'A') || setweight(to_tsvector('english', ${body}), 'B')`;
}
