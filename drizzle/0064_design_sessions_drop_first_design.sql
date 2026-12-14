ALTER TABLE "design_sessions" DROP CONSTRAINT "design_sessions_preview_token_hash_unique";--> statement-breakpoint
ALTER TABLE "design_sessions" DROP COLUMN "design";--> statement-breakpoint
ALTER TABLE "design_sessions" DROP COLUMN "preview_token_hash";--> statement-breakpoint
ALTER TABLE "design_sessions" DROP COLUMN "preview_expires_at";