-- #155: mark an item's stored Needs attention out of date whenever it, its Page's Components, or a media item it
-- shows changes. The app works the marked items out again, by the publish rules, when the filter is next used.
-- A mark already there is updated, not skipped, so it is locked: a refresh taking marks off waits for this change.
CREATE FUNCTION "public"."bc_item_attention_dirty_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  -- TG_ARGV[0]: the kind of item.
  changed record := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
  INSERT INTO public.attention_dirty (source_kind, source_id, artist_id) VALUES (TG_ARGV[0], changed.id, changed.artist_id) ON CONFLICT (source_kind, source_id) DO UPDATE SET artist_id = EXCLUDED.artist_id;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_page_attention_dirty_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  -- TG_ARGV[0]: the column naming the Page ("id" on pages, "page_id" on component_instances).
  page_in uuid := (to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END) ->> TG_ARGV[0])::uuid;
BEGIN
  INSERT INTO public.attention_dirty (source_kind, source_id, artist_id)
  SELECT 'page', p.id, s.artist_id FROM public.pages p JOIN public.sites s ON s.id = p.site_id WHERE p.id = page_in
  ON CONFLICT (source_kind, source_id) DO UPDATE SET artist_id = EXCLUDED.artist_id;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_media_attention_dirty"(media_in uuid, artist_in uuid) RETURNS void LANGUAGE sql AS $$
  INSERT INTO public.attention_dirty (source_kind, source_id, artist_id)
  SELECT u.source_kind, u.source_id, artist_in FROM public.media_usage u
  WHERE u.media_id = media_in AND u.source_kind IN ('news', 'release', 'song', 'photo-gallery', 'video-gallery', 'page')
  ON CONFLICT (source_kind, source_id) DO UPDATE SET artist_id = EXCLUDED.artist_id;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_media_attention_dirty_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.bc_media_attention_dirty(OLD.id, OLD.artist_id);
    RETURN OLD;
  END IF;
  PERFORM public.bc_media_attention_dirty(NEW.id, NEW.artist_id);
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_media_tag_attention_dirty_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  media_in uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.media_id ELSE NEW.media_id END;
BEGIN
  PERFORM public.bc_media_attention_dirty(m.id, m.artist_id) FROM public.media m WHERE m.id = media_in;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_page_attention_cleared_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM public.attention_flags WHERE source_kind = 'page' AND source_id = OLD.id;
  DELETE FROM public.attention_dirty WHERE source_kind = 'page' AND source_id = OLD.id;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE FUNCTION "public"."bc_artist_attention_cleared_trigger"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM public.attention_flags WHERE artist_id = OLD.id;
  DELETE FROM public.attention_dirty WHERE artist_id = OLD.id;
  DELETE FROM public.attention_checks WHERE artist_id = OLD.id;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "news_posts_attention" AFTER INSERT OR UPDATE OR DELETE ON "news_posts" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('news');--> statement-breakpoint
CREATE TRIGGER "gigs_attention" AFTER INSERT OR UPDATE OR DELETE ON "gigs" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('gig');--> statement-breakpoint
CREATE TRIGGER "releases_attention" AFTER INSERT OR UPDATE OR DELETE ON "releases" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('release');--> statement-breakpoint
CREATE TRIGGER "songs_attention" AFTER INSERT OR UPDATE OR DELETE ON "songs" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('song');--> statement-breakpoint
CREATE TRIGGER "photo_galleries_attention" AFTER INSERT OR UPDATE OR DELETE ON "photo_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('photo-gallery');--> statement-breakpoint
CREATE TRIGGER "video_galleries_attention" AFTER INSERT OR UPDATE OR DELETE ON "video_galleries" FOR EACH ROW EXECUTE FUNCTION public.bc_item_attention_dirty_trigger('video-gallery');--> statement-breakpoint
CREATE TRIGGER "pages_attention" AFTER INSERT OR UPDATE ON "pages" FOR EACH ROW EXECUTE FUNCTION public.bc_page_attention_dirty_trigger('id');--> statement-breakpoint
CREATE TRIGGER "pages_attention_cleared" AFTER DELETE ON "pages" FOR EACH ROW EXECUTE FUNCTION public.bc_page_attention_cleared_trigger();--> statement-breakpoint
CREATE TRIGGER "component_instances_attention" AFTER INSERT OR UPDATE OR DELETE ON "component_instances" FOR EACH ROW EXECUTE FUNCTION public.bc_page_attention_dirty_trigger('page_id');--> statement-breakpoint
-- After media_added_media_usage (triggers fire by name), so a new item's uses are known.
CREATE TRIGGER "media_attention" AFTER INSERT OR UPDATE OF "kind", "alt_text", "decorative" ON "media" FOR EACH ROW EXECUTE FUNCTION public.bc_media_attention_dirty_trigger();--> statement-breakpoint
-- Before, while media_usage still lists what used it.
CREATE TRIGGER "media_deleted_attention" BEFORE DELETE ON "media" FOR EACH ROW EXECUTE FUNCTION public.bc_media_attention_dirty_trigger();--> statement-breakpoint
CREATE TRIGGER "media_item_tags_attention" AFTER INSERT OR DELETE ON "media_item_tags" FOR EACH ROW EXECUTE FUNCTION public.bc_media_tag_attention_dirty_trigger();--> statement-breakpoint
CREATE TRIGGER "artists_attention_cleared" AFTER DELETE ON "artists" FOR EACH ROW EXECUTE FUNCTION public.bc_artist_attention_cleared_trigger();
