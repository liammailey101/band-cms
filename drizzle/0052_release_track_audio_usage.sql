-- #184: a Release uses the audio files its tracks play, live or in its Draft.
CREATE OR REPLACE FUNCTION "public"."bc_media_doc"(source_kind_in text, row_in jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE source_kind_in
    WHEN 'news' THEN concat_ws(' ', row_in ->> 'cover_image', row_in -> 'draft' ->> 'coverImage', row_in ->> 'body', row_in -> 'draft' ->> 'body')
    WHEN 'release' THEN concat_ws(' ', row_in ->> 'artwork', row_in -> 'draft' ->> 'artwork', row_in ->> 'story', row_in -> 'draft' ->> 'story', row_in ->> 'tracks', row_in -> 'draft' ->> 'tracks')
    WHEN 'song' THEN concat_ws(' ', row_in ->> 'notes', row_in -> 'draft' ->> 'notes')
    WHEN 'photo-gallery' THEN concat_ws(' ', row_in ->> 'cover', row_in ->> 'photos', row_in ->> 'draft')
    WHEN 'video-gallery' THEN concat_ws(' ', row_in ->> 'cover', row_in ->> 'videos', row_in ->> 'draft')
    WHEN 'profile' THEN concat_ws(' ', row_in ->> 'logo', row_in ->> 'tech_rider', row_in ->> 'hero_images', row_in ->> 'press_photos', row_in ->> 'long_bio')
    WHEN 'lineup-member' THEN row_in ->> 'photo'
  END;
$$;--> statement-breakpoint
SELECT public.bc_set_media_usage('release', id, artist_id, public.bc_media_doc('release', to_jsonb(t))) FROM public.releases t;
