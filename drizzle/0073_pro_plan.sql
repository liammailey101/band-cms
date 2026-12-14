ALTER TYPE "public"."site_plan" ADD VALUE 'pro';--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD COLUMN "pro_quantity" integer;--> statement-breakpoint
ALTER TABLE "design_sessions" ADD COLUMN "refines_site" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "design_steps" ADD COLUMN "allowance" text;