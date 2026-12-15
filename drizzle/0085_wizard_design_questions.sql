ALTER TABLE "site_wizards" ADD COLUMN "questions" jsonb;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "questions_skipped" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "questions_for" text;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "question_runs" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "question_answers" jsonb DEFAULT '{}'::jsonb NOT NULL;