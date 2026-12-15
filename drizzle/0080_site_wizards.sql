CREATE TABLE "site_wizard_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wizard_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_wizards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"created_by" uuid,
	"artist_id" uuid,
	"new_artist_name" text,
	"genre" text DEFAULT '' NOT NULL,
	"purpose" text,
	"features" jsonb,
	"brief" text DEFAULT '' NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_wizard_photos" ADD CONSTRAINT "site_wizard_photos_wizard_id_site_wizards_id_fk" FOREIGN KEY ("wizard_id") REFERENCES "public"."site_wizards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD CONSTRAINT "site_wizards_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD CONSTRAINT "site_wizards_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD CONSTRAINT "site_wizards_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_wizard_photos_wizard" ON "site_wizard_photos" USING btree ("wizard_id");--> statement-breakpoint
CREATE INDEX "site_wizards_workspace" ON "site_wizards" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "site_wizards_artist" ON "site_wizards" USING btree ("artist_id");