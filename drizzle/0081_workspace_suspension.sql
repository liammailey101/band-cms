CREATE TYPE "public"."suspension_cause" AS ENUM('payment', 'by-hand');--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "suspended_for" "suspension_cause";