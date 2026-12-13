CREATE TABLE "social_feed_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"external_id" text NOT NULL,
	"caption" text DEFAULT '' NOT NULL,
	"media_type" text NOT NULL,
	"permalink" text NOT NULL,
	"posted_at" timestamp with time zone NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_feed_posts" ADD CONSTRAINT "social_feed_posts_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "social_feed_posts_artist_external" ON "social_feed_posts" USING btree ("artist_id","external_id");--> statement-breakpoint
CREATE INDEX "social_feed_posts_artist_posted" ON "social_feed_posts" USING btree ("artist_id","posted_at");--> statement-breakpoint
CREATE TRIGGER "social_feed_posts_cache_version" AFTER INSERT OR UPDATE OR DELETE ON "social_feed_posts" FOR EACH ROW EXECUTE FUNCTION bump_artist_cache_version('artist');
