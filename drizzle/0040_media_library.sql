ALTER TABLE "media" ADD COLUMN "content_hash" text;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "file_version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "focal_x" smallint;--> statement-breakpoint
ALTER TABLE "media" ADD COLUMN "focal_y" smallint;--> statement-breakpoint
ALTER TABLE "staff" ADD COLUMN "list_views" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
CREATE INDEX "media_artist_hash" ON "media" USING btree ("artist_id","content_hash");