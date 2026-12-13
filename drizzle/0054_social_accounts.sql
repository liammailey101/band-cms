CREATE TYPE "public"."social_network" AS ENUM('facebook', 'instagram', 'tiktok');--> statement-breakpoint
CREATE TYPE "public"."social_post_status" AS ENUM('waiting', 'sent', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "social_accounts" (
	"artist_id" uuid NOT NULL,
	"network" "social_network" NOT NULL,
	"external_id" text NOT NULL,
	"name" text NOT NULL,
	"access_token_encrypted" text NOT NULL,
	"token_expires_at" timestamp with time zone,
	"needs_reconnect_since" timestamp with time zone,
	"connected_by" uuid,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"post_by_default" boolean DEFAULT true NOT NULL,
	CONSTRAINT "social_accounts_artist_id_network_pk" PRIMARY KEY("artist_id","network")
);
--> statement-breakpoint
CREATE TABLE "social_connections" (
	"state_hash" text PRIMARY KEY NOT NULL,
	"artist_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"offered_encrypted" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "social_post_targets" (
	"post_id" uuid NOT NULL,
	"network" "social_network" NOT NULL,
	"text" text NOT NULL,
	"image_id" uuid,
	"image_url" text,
	"status" "social_post_status" DEFAULT 'waiting' NOT NULL,
	"external_url" text,
	"failure" text,
	"sent_at" timestamp with time zone,
	CONSTRAINT "social_post_targets_post_id_network_pk" PRIMARY KEY("post_id","network")
);
--> statement-breakpoint
CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"content_type" text NOT NULL,
	"item_id" uuid NOT NULL,
	"item_title" text NOT NULL,
	"site_id" uuid,
	"link" text,
	"send_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_accounts" ADD CONSTRAINT "social_accounts_connected_by_staff_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_connections" ADD CONSTRAINT "social_connections_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_post_id_social_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."social_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_targets" ADD CONSTRAINT "social_post_targets_image_id_media_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_connections_artist" ON "social_connections" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "social_connections_staff" ON "social_connections" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "social_posts_artist" ON "social_posts" USING btree ("artist_id","created_at");--> statement-breakpoint
CREATE INDEX "social_posts_due" ON "social_posts" USING btree ("send_at") WHERE "social_posts"."claimed_at" is null;