-- #153: what Site search reads from each item (src/db/search-text.ts), stored with a GIN index. The
-- text functions are immutable so the stored columns can use them. Keep them in step with
-- src/content/site-search.ts and LINK in src/components/rich-text-links.ts.
CREATE FUNCTION "bc_json_text"(doc jsonb, path jsonpath) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce((SELECT string_agg(x #>> '{}', ' ') FROM jsonb_path_query(doc, path) x), '')
$$;--> statement-breakpoint
CREATE FUNCTION "bc_words"(words text[]) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(array_to_string(words, ' '), '')
$$;--> statement-breakpoint
CREATE FUNCTION "bc_rich_text"(doc jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace(
    regexp_replace(
      replace(regexp_replace(bc_json_text(doc, '$[*].text') || ' ' || bc_json_text(doc, '$[*].items[*]'), '\[([^]\n]+)\]\(([^()\s]+)\)', '\1', 'g'), '**', ''),
      '(^|[^[:alnum:]_])_([^\s_](.*?[^\s_])?)_(?![[:alnum:]_])', '\1\2', 'g'),
    '\\([*_\\])', '\1', 'g')
$$;
--> statement-breakpoint
ALTER TABLE "gigs" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', venue || case when city <> '' then ', ' || city else '' end), 'A') || setweight(to_tsvector('english', country || ' ' || bc_words(support_acts) || ' ' || bc_words(set_list)), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "news_posts" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', summary || ' ' || bc_words(tags) || ' ' || bc_rich_text(body)), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "photo_galleries" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', bc_json_text(photos, '$[*].caption') || ' ' || bc_json_text(photos, '$[*].credit')), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "releases" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', label || ' ' || credits || ' ' || bc_json_text(tracks, '$[*].title') || ' ' || bc_json_text(personnel, '$[*].name') || ' ' || bc_rich_text(story)), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "songs" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', writers || ' ' || lyrics || ' ' || bc_rich_text(notes)), 'B')) STORED;--> statement-breakpoint
ALTER TABLE "video_galleries" ADD COLUMN "search_doc" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', title), 'A') || setweight(to_tsvector('english', description || ' ' || bc_json_text(videos, '$[*].title') || ' ' || bc_json_text(videos, '$[*].description')), 'B')) STORED;--> statement-breakpoint
CREATE INDEX "gigs_search" ON "gigs" USING gin ("search_doc");--> statement-breakpoint
CREATE INDEX "news_posts_search" ON "news_posts" USING gin ("search_doc");--> statement-breakpoint
CREATE INDEX "photo_galleries_search" ON "photo_galleries" USING gin ("search_doc");--> statement-breakpoint
CREATE INDEX "releases_search" ON "releases" USING gin ("search_doc");--> statement-breakpoint
CREATE INDEX "songs_search" ON "songs" USING gin ("search_doc");--> statement-breakpoint
CREATE INDEX "video_galleries_search" ON "video_galleries" USING gin ("search_doc");