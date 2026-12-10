CREATE TYPE "public"."fan_data_request_kind" AS ENUM('list-export', 'fan-export', 'fan-deletion');--> statement-breakpoint
CREATE TABLE "fan_data_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"kind" "fan_data_request_kind" NOT NULL,
	"member_number" integer,
	"fan_count" integer,
	"staff_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "fan_data_requests" ADD CONSTRAINT "fan_data_requests_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_data_requests" ADD CONSTRAINT "fan_data_requests_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fan_data_requests_artist_created" ON "fan_data_requests" USING btree ("artist_id","created_at");