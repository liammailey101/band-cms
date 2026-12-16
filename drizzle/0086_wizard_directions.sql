CREATE TABLE "site_wizard_directions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wizard_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"origin" text NOT NULL,
	"round" integer,
	"name" text NOT NULL,
	"why" text NOT NULL,
	"site_wireframe" text NOT NULL,
	"pages" jsonb NOT NULL,
	"css" text NOT NULL,
	"asked" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "direction_rounds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD COLUMN "direction_mixes" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "site_wizard_directions" ADD CONSTRAINT "site_wizard_directions_wizard_id_site_wizards_id_fk" FOREIGN KEY ("wizard_id") REFERENCES "public"."site_wizards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "site_wizard_directions_number" ON "site_wizard_directions" USING btree ("wizard_id","number");