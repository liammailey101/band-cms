CREATE TABLE "creator_asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"step_id" uuid,
	"wizard_id" uuid,
	"number" integer NOT NULL,
	"kind" text NOT NULL,
	"text" text NOT NULL,
	"choices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"answer" text,
	"media_id" uuid,
	"wizard_photo_id" uuid,
	"skipped" boolean DEFAULT false NOT NULL,
	"answered_by" uuid,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "creator_asks_one_owner" CHECK (("creator_asks"."step_id" is null) <> ("creator_asks"."wizard_id" is null))
);
--> statement-breakpoint
ALTER TABLE "creator_asks" ADD CONSTRAINT "creator_asks_step_id_design_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."design_steps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_asks" ADD CONSTRAINT "creator_asks_wizard_id_site_wizards_id_fk" FOREIGN KEY ("wizard_id") REFERENCES "public"."site_wizards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_asks" ADD CONSTRAINT "creator_asks_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_asks" ADD CONSTRAINT "creator_asks_wizard_photo_id_site_wizard_photos_id_fk" FOREIGN KEY ("wizard_photo_id") REFERENCES "public"."site_wizard_photos"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "creator_asks" ADD CONSTRAINT "creator_asks_answered_by_staff_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "creator_asks_step_number" ON "creator_asks" USING btree ("step_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "creator_asks_wizard_number" ON "creator_asks" USING btree ("wizard_id","number");