CREATE TYPE "public"."mailing_list_provider" AS ENUM('mailchimp', 'kit');--> statement-breakpoint
CREATE TABLE "mailing_lists" (
	"artist_id" uuid PRIMARY KEY NOT NULL,
	"provider" "mailing_list_provider" NOT NULL,
	"api_key_encrypted" text NOT NULL,
	"list_id" text,
	"list_name" text,
	"connected_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mailing_lists" ADD CONSTRAINT "mailing_lists_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mailing_lists" ADD CONSTRAINT "mailing_lists_connected_by_staff_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;