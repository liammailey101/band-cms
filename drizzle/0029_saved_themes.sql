CREATE TABLE "saved_themes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"tokens" jsonb NOT NULL,
	"custom_css" text DEFAULT '' NOT NULL,
	"saved_from_site_id" uuid,
	"saved_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "saved_themes" ADD CONSTRAINT "saved_themes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_themes" ADD CONSTRAINT "saved_themes_saved_from_site_id_sites_id_fk" FOREIGN KEY ("saved_from_site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_themes" ADD CONSTRAINT "saved_themes_saved_by_staff_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "saved_themes_workspace_name_unique" ON "saved_themes" USING btree ("workspace_id",lower("name"));