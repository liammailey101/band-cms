CREATE TYPE "public"."release_type" AS ENUM('album', 'ep', 'single', 'live', 'compilation', 'other');--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'release';--> statement-breakpoint
CREATE TABLE "releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"type" "release_type" DEFAULT 'album' NOT NULL,
	"release_date" date NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"artwork" uuid,
	"tracks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"streaming_links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"buy_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"smart_link" text,
	"pre_save_link" text,
	"story" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"credits" text DEFAULT '' NOT NULL,
	"personnel" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"draft" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_artwork_media_id_fk" FOREIGN KEY ("artwork") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "releases" ADD CONSTRAINT "releases_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "releases_artist_slug_unique" ON "releases" USING btree ("artist_id","slug");--> statement-breakpoint
CREATE INDEX "releases_artist_date" ON "releases" USING btree ("artist_id","release_date");