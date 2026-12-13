CREATE TYPE "public"."site_plan" AS ENUM('standard', 'plus');--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD COLUMN "plus_quantity" integer;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "plan" "site_plan" DEFAULT 'standard' NOT NULL;