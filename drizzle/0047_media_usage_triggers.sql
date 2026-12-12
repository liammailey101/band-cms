-- #154: keep media_usage from the media ids each using row mentions, live or in its Draft, in the same
-- columns the old LIKE '%<id>%' checks looked at (bc_media_doc). Only ids of the row's own Artist's media count.
CREATE FUNCTION "public"."bc_media_doc"(source_kind_in text, row_in jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE source_kind_in
    WHEN 'news' THEN concat_ws(' ', row_in ->> 'cover_image', row_in -> 'draft' ->> 'coverImage', row_in ->> 'body', row_in -> 'draft' ->> 'body')
    WHEN 'release' THEN concat_ws(' ', row_in ->> 'artwork', row_in -> 'draft' ->> 'artwork', row_in ->> 'story', row_in -> 'draft' ->> 'story')
    WHEN 'song' THEN concat_ws(' ', row_in ->> 'notes', row_in -> 'draft' ->> 'notes')
    WHEN 'photo-gallery' THEN concat_ws(' ', row_in ->> 'cover', row_in ->> 'photos', row_in ->> 'draft')
    WHEN 'video-gallery' THEN concat_ws(' ', row_in ->> 'cover', row_in ->> 'videos', row_in ->> 'draft')
    WHEN 'profile' THEN concat_ws(' ', row_in ->> 'logo', row_in ->> 'tech_rider', row_in ->> 'hero_images', row_in ->> 'press_photos', row_in ->> 'long_bio')
    WHEN 'lineup-member' THEN row_in ->> 'photo'
  END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_set_media_usage"(source_kind_in text, source_in uuid, artist_in uuid, doc_in text) RETURNS void LANGUAGE sql AS $$
  -- Parameters carry an _in suffix: media has its own "kind" column, which would win over a parameter of that name.
  DELETE FROM public.media_usage u WHERE u.source_kind = source_kind_in AND u.source_id = source_in;
  INSERT INTO public.media_usage (media_id, source_kind, source_id)
  SELECT DISTINCT m.id, source_kind_in, source_in
  FROM regexp_matches(coalesce(doc_in, ''), '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}', 'g') AS mentioned(ids)
  JOIN public.media m ON m.id = mentioned.ids[1]::uuid AND m.artist_id = artist_in
  ON CONFLICT DO NOTHING;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_refresh_page_media_usage"(page_in uuid) RETURNS void LANGUAGE sql AS $$
  -- A Page's uses come from its Draft and all its Components; lock the Page so two saves can't lose each other's.
  SELECT 1 FROM public.pages WHERE id = page_in FOR UPDATE;
  DELETE FROM public.media_usage u WHERE u.source_kind = 'page' AND u.source_id = page_in;
  SELECT public.bc_set_media_usage('page', p.id, s.artist_id,
    coalesce(p.draft::text, '') || ' ' || coalesce((SELECT string_agg(c.props::text, ' ') FROM public.component_instances c WHERE c.page_id = p.id), ''))
  FROM public.pages p JOIN public.sites s ON s.id = p.site_id WHERE p.id = page_in;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_item_media_usage_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  -- TG_ARGV[0]: the kind of item; TG_ARGV[1]: the column holding its id.
  source_kind_in text := TG_ARGV[0];
  id_column text := TG_ARGV[1];
  new_doc text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.media_usage u WHERE u.source_kind = source_kind_in AND u.source_id = (to_jsonb(OLD) ->> id_column)::uuid;
    RETURN NULL;
  END IF;
  new_doc := public.bc_media_doc(source_kind_in, to_jsonb(NEW));
  IF TG_OP = 'UPDATE' AND new_doc IS NOT DISTINCT FROM public.bc_media_doc(source_kind_in, to_jsonb(OLD)) THEN
    RETURN NULL;
  END IF;
  PERFORM public.bc_set_media_usage(source_kind_in, (to_jsonb(NEW) ->> id_column)::uuid, NEW.artist_id, new_doc);
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_page_media_usage_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.media_usage u WHERE u.source_kind = 'page' AND u.source_id = OLD.id;
  ELSE
    PERFORM public.bc_refresh_page_media_usage(NEW.id);
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- Per statement, so saving a Page's N Components rebuilds each Page once, not N times.
CREATE FUNCTION "public"."bc_component_media_usage_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.bc_refresh_page_media_usage(changed.page_id) FROM (SELECT DISTINCT page_id FROM new_rows) changed;
  ELSIF TG_OP = 'UPDATE' THEN
    PERFORM public.bc_refresh_page_media_usage(changed.page_id) FROM (SELECT page_id FROM new_rows UNION SELECT page_id FROM old_rows) changed;
  ELSE
    PERFORM public.bc_refresh_page_media_usage(changed.page_id) FROM (SELECT DISTINCT page_id FROM old_rows) changed;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
-- A media item added after an item already names it (a re-run import) is found the slow way, once.
CREATE FUNCTION "public"."bc_new_media_usage_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  mentions text := '%' || NEW.id::text || '%';
BEGIN
  INSERT INTO public.media_usage (media_id, source_kind, source_id)
  SELECT NEW.id, 'news', t.id FROM public.news_posts t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('news', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'release', t.id FROM public.releases t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('release', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'song', t.id FROM public.songs t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('song', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'photo-gallery', t.id FROM public.photo_galleries t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('photo-gallery', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'video-gallery', t.id FROM public.video_galleries t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('video-gallery', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'profile', t.artist_id FROM public.artist_profiles t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('profile', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'lineup-member', t.id FROM public.lineup_members t WHERE t.artist_id = NEW.artist_id AND public.bc_media_doc('lineup-member', to_jsonb(t)) ILIKE mentions
  UNION SELECT NEW.id, 'page', p.id FROM public.pages p JOIN public.sites s ON s.id = p.site_id
    WHERE s.artist_id = NEW.artist_id AND (p.draft::text ILIKE mentions OR EXISTS (SELECT 1 FROM public.component_instances c WHERE c.page_id = p.id AND c.props::text ILIKE mentions))
  ON CONFLICT DO NOTHING;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "news_posts_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "news_posts" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('news', 'id');--> statement-breakpoint
CREATE TRIGGER "releases_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "releases" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('release', 'id');--> statement-breakpoint
CREATE TRIGGER "songs_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "songs" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('song', 'id');--> statement-breakpoint
CREATE TRIGGER "photo_galleries_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "photo_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('photo-gallery', 'id');--> statement-breakpoint
CREATE TRIGGER "video_galleries_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "video_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('video-gallery', 'id');--> statement-breakpoint
CREATE TRIGGER "artist_profiles_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "artist_profiles" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('profile', 'artist_id');--> statement-breakpoint
CREATE TRIGGER "lineup_members_media_usage" AFTER INSERT OR UPDATE OR DELETE ON "lineup_members" FOR EACH ROW EXECUTE FUNCTION public.bc_item_media_usage_trigger('lineup-member', 'id');--> statement-breakpoint
CREATE TRIGGER "pages_media_usage" AFTER INSERT OR DELETE OR UPDATE OF "draft" ON "pages" FOR EACH ROW EXECUTE FUNCTION public.bc_page_media_usage_trigger();--> statement-breakpoint
CREATE TRIGGER "component_instances_added_media_usage" AFTER INSERT ON "component_instances" REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.bc_component_media_usage_trigger();--> statement-breakpoint
CREATE TRIGGER "component_instances_changed_media_usage" AFTER UPDATE ON "component_instances" REFERENCING OLD TABLE AS old_rows NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.bc_component_media_usage_trigger();--> statement-breakpoint
CREATE TRIGGER "component_instances_removed_media_usage" AFTER DELETE ON "component_instances" REFERENCING OLD TABLE AS old_rows FOR EACH STATEMENT EXECUTE FUNCTION public.bc_component_media_usage_trigger();--> statement-breakpoint
CREATE TRIGGER "media_added_media_usage" AFTER INSERT ON "media" FOR EACH ROW EXECUTE FUNCTION public.bc_new_media_usage_trigger();--> statement-breakpoint
-- What is already there.
SELECT public.bc_set_media_usage('news', id, artist_id, public.bc_media_doc('news', to_jsonb(t))) FROM public.news_posts t;--> statement-breakpoint
SELECT public.bc_set_media_usage('release', id, artist_id, public.bc_media_doc('release', to_jsonb(t))) FROM public.releases t;--> statement-breakpoint
SELECT public.bc_set_media_usage('song', id, artist_id, public.bc_media_doc('song', to_jsonb(t))) FROM public.songs t;--> statement-breakpoint
SELECT public.bc_set_media_usage('photo-gallery', id, artist_id, public.bc_media_doc('photo-gallery', to_jsonb(t))) FROM public.photo_galleries t;--> statement-breakpoint
SELECT public.bc_set_media_usage('video-gallery', id, artist_id, public.bc_media_doc('video-gallery', to_jsonb(t))) FROM public.video_galleries t;--> statement-breakpoint
SELECT public.bc_set_media_usage('profile', artist_id, artist_id, public.bc_media_doc('profile', to_jsonb(t))) FROM public.artist_profiles t;--> statement-breakpoint
SELECT public.bc_set_media_usage('lineup-member', id, artist_id, public.bc_media_doc('lineup-member', to_jsonb(t))) FROM public.lineup_members t;--> statement-breakpoint
SELECT public.bc_refresh_page_media_usage(id) FROM public.pages;
