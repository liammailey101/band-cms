CREATE TABLE "media_tag_suggestions" (
	"media_id" uuid PRIMARY KEY NOT NULL,
	"artist_id" uuid NOT NULL,
	"usage_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"vision_tags" text[],
	"alt_text" text,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_tag_suggestions" ADD CONSTRAINT "media_tag_suggestions_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_tag_suggestions" ADD CONSTRAINT "media_tag_suggestions_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;