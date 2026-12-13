CREATE TABLE "social_post_requests" (
	"approval_id" uuid PRIMARY KEY NOT NULL,
	"artist_id" uuid NOT NULL,
	"content_type" text NOT NULL,
	"item_id" uuid NOT NULL,
	"networks" "social_network"[] NOT NULL,
	"texts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"site_id" uuid,
	"send_at" timestamp with time zone,
	"requested_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "social_post_requests" ADD CONSTRAINT "social_post_requests_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_requests" ADD CONSTRAINT "social_post_requests_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_requests" ADD CONSTRAINT "social_post_requests_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_requests" ADD CONSTRAINT "social_post_requests_requested_by_staff_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "social_post_requests_artist" ON "social_post_requests" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "social_post_requests_item" ON "social_post_requests" USING btree ("item_id");