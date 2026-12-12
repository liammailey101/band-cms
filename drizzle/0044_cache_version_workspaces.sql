-- #152 review: count a Workspace rename for each of its Artists (legal pages may show its name), and
-- count a row that moves to another owner for both owners.
CREATE OR REPLACE FUNCTION "bump_artist_cache_version"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  changed jsonb;
  owner uuid;
  owners uuid[] := '{}';
BEGIN
  FOREACH changed IN ARRAY ARRAY[to_jsonb(OLD), to_jsonb(NEW)] LOOP
    CONTINUE WHEN changed IS NULL;
    -- TG_ARGV[0] says how the changed row names its Artist.
    IF TG_ARGV[0] = 'artist' THEN
      owners := owners || (changed ->> 'artist_id')::uuid;
    ELSIF TG_ARGV[0] = 'self' THEN
      owners := owners || (changed ->> 'id')::uuid;
    ELSIF TG_ARGV[0] = 'site' THEN
      owners := owners || ARRAY(SELECT s.artist_id FROM sites s WHERE s.id = (changed ->> 'site_id')::uuid);
    ELSIF TG_ARGV[0] = 'page' THEN
      owners := owners || ARRAY(SELECT s.artist_id FROM pages p JOIN sites s ON s.id = p.site_id WHERE p.id = (changed ->> 'page_id')::uuid);
    ELSIF TG_ARGV[0] = 'workspace' THEN
      owners := owners || ARRAY(SELECT a.id FROM artists a WHERE a.workspace_id = (changed ->> 'id')::uuid);
    END IF;
  END LOOP;
  FOR owner IN SELECT DISTINCT o FROM unnest(owners) o WHERE o IS NOT NULL ORDER BY o LOOP
    INSERT INTO artist_cache_versions (artist_id, version) VALUES (owner, 1)
    ON CONFLICT (artist_id) DO UPDATE SET version = artist_cache_versions.version + 1;
  END LOOP;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "workspaces_cache_version" AFTER UPDATE OF "name" ON "workspaces" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('workspace');
