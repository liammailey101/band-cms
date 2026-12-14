CREATE TABLE "design_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"created_by" uuid,
	"brief" text NOT NULL,
	"design" jsonb,
	"failure" text,
	"preview_token_hash" text,
	"preview_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "design_sessions_preview_token_hash_unique" UNIQUE("preview_token_hash")
);
--> statement-breakpoint
ALTER TABLE "design_sessions" ADD CONSTRAINT "design_sessions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_sessions" ADD CONSTRAINT "design_sessions_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_sessions_site" ON "design_sessions" USING btree ("site_id");