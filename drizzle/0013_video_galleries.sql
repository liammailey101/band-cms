ALTER TYPE "public"."content_type" ADD VALUE 'video-gallery';--> statement-breakpoint
CREATE TABLE "video_galleries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"date" date NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"cover" uuid,
	"videos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"draft" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "video_galleries" ADD CONSTRAINT "video_galleries_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_galleries" ADD CONSTRAINT "video_galleries_cover_media_id_fk" FOREIGN KEY ("cover") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_galleries" ADD CONSTRAINT "video_galleries_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "video_galleries_artist_slug_unique" ON "video_galleries" USING btree ("artist_id","slug");--> statement-breakpoint
CREATE INDEX "video_galleries_artist_date" ON "video_galleries" USING btree ("artist_id","date");