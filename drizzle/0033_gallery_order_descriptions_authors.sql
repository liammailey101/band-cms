ALTER TABLE "news_posts" ADD COLUMN "author" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_galleries" ADD COLUMN "description" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "photo_galleries" ADD COLUMN "list_position" integer;--> statement-breakpoint
ALTER TABLE "video_galleries" ADD COLUMN "list_position" integer;