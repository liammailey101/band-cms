CREATE TYPE "public"."gig_status" AS ENUM('tickets-soon', 'on-sale', 'sold-out', 'free', 'postponed', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."content_type" ADD VALUE 'gig';--> statement-breakpoint
CREATE TABLE "gigs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"date" date NOT NULL,
	"time" text,
	"venue" text NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"ticket_url" text,
	"status" "gig_status" DEFAULT 'on-sale' NOT NULL,
	"support_acts" text[] DEFAULT '{}'::text[] NOT NULL,
	"set_list" text[] DEFAULT '{}'::text[] NOT NULL,
	"gallery_url" text,
	"published_at" timestamp with time zone,
	"draft" jsonb,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gigs" ADD CONSTRAINT "gigs_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gigs" ADD CONSTRAINT "gigs_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gigs_artist_slug_unique" ON "gigs" USING btree ("artist_id","slug");--> statement-breakpoint
CREATE INDEX "gigs_artist_date" ON "gigs" USING btree ("artist_id","date");