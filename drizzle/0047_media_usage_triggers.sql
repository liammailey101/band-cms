-- #154: keep media_usage from every media id each using row mentions (live columns and Draft alike),
-- the same places the old LIKE '%<id>%' checks looked. Only ids of the row's own Artist's media count.
CREATE FUNCTION "public"."bc_set_media_usage"(source_kind_in text, source_in uuid, artist_in uuid, doc_in text) RETURNS void LANGUAGE sql AS $$
  -- Parameters carry an _in suffix: media has its own "kind" column, which would win over a parameter of that name.
  DELETE FROM public.media_usage u WHERE u.source_kind = source_kind_in AND u.source_id = source_in;
  INSERT INTO public.media_usage (media_id, source_kind, source_id)
  SELECT DISTINCT m.id, source_kind_in, source_in
  FROM regexp_matches(coalesce(doc_in, ''), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS found(ids)
  JOIN public.media m ON m.id = found.ids[1]::uuid AND m.artist_id = artist_in;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_refresh_page_media_usage"(page_in uuid) RETURNS void LANGUAGE sql AS $$
  DELETE FROM public.media_usage u WHERE u.source_kind = 'page' AND u.source_id = page_in;
  SELECT public.bc_set_media_usage('page', p.id, s.artist_id,
    coalesce(p.draft::text, '') || ' ' || coalesce((SELECT string_agg(c.props::text, ' ') FROM public.component_instances c WHERE c.page_id = p.id), ''))
  FROM public.pages p JOIN public.sites s ON s.id = p.site_id WHERE p.id = page_in;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_media_usage_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  -- TG_ARGV[0]: the kind of source ("page" for Pages and their Components); TG_ARGV[1]: the column naming it.
  kind text := TG_ARGV[0];
  id_column text := TG_ARGV[1];
  old_row jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) - 'search_doc' END;
  new_row jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) - 'search_doc' END;
BEGIN
  IF kind = 'page' THEN
    IF old_row IS NOT NULL THEN PERFORM public.bc_refresh_page_media_usage((old_row ->> id_column)::uuid); END IF;
    IF new_row IS NOT NULL AND new_row ->> id_column IS DISTINCT FROM old_row ->> id_column THEN
      PERFORM public.bc_refresh_page_media_usage((new_row ->> id_column)::uuid);
    END IF;
  ELSE
    IF old_row IS NOT NULL THEN
      DELETE FROM public.media_usage WHERE source_kind = kind AND source_id = (old_row ->> id_column)::uuid;
    END IF;
    IF new_row IS NOT NULL THEN
      PERFORM public.bc_set_media_usage(kind, (new_row ->> id_column)::uuid, (new_row ->> 'artist_id')::uuid, new_row::text);
    END IF;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "news_posts_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "news_posts" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('news', 'id');--> statement-breakpoint
CREATE TRIGGER "releases_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "releases" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('release', 'id');--> statement-breakpoint
CREATE TRIGGER "songs_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "songs" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('song', 'id');--> statement-breakpoint
CREATE TRIGGER "photo_galleries_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "photo_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('photo-gallery', 'id');--> statement-breakpoint
CREATE TRIGGER "video_galleries_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "video_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('video-gallery', 'id');--> statement-breakpoint
CREATE TRIGGER "artist_profiles_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "artist_profiles" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('profile', 'artist_id');--> statement-breakpoint
CREATE TRIGGER "lineup_members_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "lineup_members" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('lineup-member', 'id');--> statement-breakpoint
CREATE TRIGGER "pages_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "pages" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('page', 'id');--> statement-breakpoint
CREATE TRIGGER "component_instances_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "component_instances" FOR EACH ROW EXECUTE FUNCTION public.bc_media_usage_trigger('page', 'page_id');--> statement-breakpoint
-- What is already there.
SELECT public.bc_set_media_usage('news', id, artist_id, (to_jsonb(t) - 'search_doc')::text) FROM news_posts t;--> statement-breakpoint
SELECT public.bc_set_media_usage('release', id, artist_id, (to_jsonb(t) - 'search_doc')::text) FROM releases t;--> statement-breakpoint
SELECT public.bc_set_media_usage('song', id, artist_id, (to_jsonb(t) - 'search_doc')::text) FROM songs t;--> statement-breakpoint
SELECT public.bc_set_media_usage('photo-gallery', id, artist_id, (to_jsonb(t) - 'search_doc')::text) FROM photo_galleries t;--> statement-breakpoint
SELECT public.bc_set_media_usage('video-gallery', id, artist_id, (to_jsonb(t) - 'search_doc')::text) FROM video_galleries t;--> statement-breakpoint
SELECT public.bc_set_media_usage('profile', artist_id, artist_id, to_jsonb(t)::text) FROM artist_profiles t;--> statement-breakpoint
SELECT public.bc_set_media_usage('lineup-member', id, artist_id, to_jsonb(t)::text) FROM lineup_members t;--> statement-breakpoint
SELECT public.bc_refresh_page_media_usage(id) FROM pages;
