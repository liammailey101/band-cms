CREATE TABLE "artist_cache_versions" (
	"artist_id" uuid PRIMARY KEY NOT NULL,
	"version" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE FUNCTION "bump_artist_cache_version"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb := to_jsonb(COALESCE(NEW, OLD));
  artist uuid;
BEGIN
  -- TG_ARGV[0] says how the changed row names its Artist.
  IF TG_ARGV[0] = 'artist' THEN
    artist := (changed ->> 'artist_id')::uuid;
  ELSIF TG_ARGV[0] = 'self' THEN
    artist := (changed ->> 'id')::uuid;
  ELSIF TG_ARGV[0] = 'site' THEN
    SELECT s.artist_id INTO artist FROM sites s WHERE s.id = (changed ->> 'site_id')::uuid;
  ELSIF TG_ARGV[0] = 'page' THEN
    SELECT s.artist_id INTO artist FROM pages p JOIN sites s ON s.id = p.site_id WHERE p.id = (changed ->> 'page_id')::uuid;
  END IF;
  IF artist IS NOT NULL THEN
    INSERT INTO artist_cache_versions (artist_id, version) VALUES (artist, 1)
    ON CONFLICT (artist_id) DO UPDATE SET version = artist_cache_versions.version + 1;
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "artists_cache_version" AFTER UPDATE OF "name" ON "artists" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('self');--> statement-breakpoint
CREATE TRIGGER "sites_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "sites" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "pages_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "pages" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('site');--> statement-breakpoint
CREATE TRIGGER "component_instances_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "component_instances" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('page');--> statement-breakpoint
CREATE TRIGGER "theme_versions_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "theme_versions" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('site');--> statement-breakpoint
CREATE TRIGGER "site_legal_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "site_legal" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('site');--> statement-breakpoint
CREATE TRIGGER "artist_profiles_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "artist_profiles" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "lineup_members_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "lineup_members" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "press_quotes_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "press_quotes" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "presale_codes_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "presale_codes" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "media_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "media" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "news_posts_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "news_posts" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "gigs_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "gigs" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "releases_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "releases" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "photo_galleries_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "photo_galleries" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "video_galleries_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "video_galleries" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "songs_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "songs" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "content_old_slugs_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "content_old_slugs" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "fan_stories_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "fan_stories" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');--> statement-breakpoint
CREATE TRIGGER "mailing_lists_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "mailing_lists" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');
