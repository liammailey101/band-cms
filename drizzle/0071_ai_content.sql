ALTER TABLE "design_steps" ADD COLUMN "news_post_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "design_steps" ADD COLUMN "profile_proposal" jsonb;--> statement-breakpoint
ALTER TABLE "news_posts" ADD COLUMN "made_by_ai" boolean DEFAULT false NOT NULL;