CREATE TYPE "public"."content_type" AS ENUM('news');--> statement-breakpoint
CREATE TABLE "news_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"body" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"cover_image" uuid,
	"tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"published_at" timestamp with time zone,
	"draft" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "detail_of" "content_type";--> statement-breakpoint
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_cover_image_media_id_fk" FOREIGN KEY ("cover_image") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "news_posts" ADD CONSTRAINT "news_posts_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "news_posts_artist_slug_unique" ON "news_posts" USING btree ("artist_id","slug");--> statement-breakpoint
CREATE INDEX "news_posts_artist_published" ON "news_posts" USING btree ("artist_id","published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_site_detail_unique" ON "pages" USING btree ("site_id","detail_of") WHERE "pages"."detail_of" is not null;