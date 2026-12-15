CREATE TYPE "public"."suspension_cause" AS ENUM('payment', 'by-hand');--> statement-breakpoint
ALTER TABLE "billing_accounts" ADD COLUMN "status_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "suspended_for" "suspension_cause";--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_suspended_with_cause" CHECK (("workspaces"."suspended_at" is null) = ("workspaces"."suspended_for" is null));