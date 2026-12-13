ALTER TABLE "social_accounts" ADD COLUMN "refresh_token_encrypted" text;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD COLUMN "video_id" uuid;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD COLUMN "tiktok" jsonb;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_video_id_media_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;