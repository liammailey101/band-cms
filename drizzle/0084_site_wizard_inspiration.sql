CREATE TABLE "site_wizard_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wizard_id" uuid NOT NULL,
	"filename" text NOT NULL,
	"content_type" text NOT NULL,
	"size" integer NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_wizard_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wizard_id" uuid NOT NULL,
	"url" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text NOT NULL,
	"shots" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"own_site" boolean DEFAULT false NOT NULL,
	"own_site_confirmed_by" uuid,
	"own_site_confirmed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_wizard_images" ADD CONSTRAINT "site_wizard_images_wizard_id_site_wizards_id_fk" FOREIGN KEY ("wizard_id") REFERENCES "public"."site_wizards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wizard_links" ADD CONSTRAINT "site_wizard_links_wizard_id_site_wizards_id_fk" FOREIGN KEY ("wizard_id") REFERENCES "public"."site_wizards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_wizard_links" ADD CONSTRAINT "site_wizard_links_own_site_confirmed_by_staff_id_fk" FOREIGN KEY ("own_site_confirmed_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_wizard_images_wizard" ON "site_wizard_images" USING btree ("wizard_id");--> statement-breakpoint
CREATE INDEX "site_wizard_links_wizard" ON "site_wizard_links" USING btree ("wizard_id");--> statement-breakpoint
CREATE UNIQUE INDEX "site_wizard_links_one_own_site" ON "site_wizard_links" USING btree ("wizard_id") WHERE "site_wizard_links"."own_site";