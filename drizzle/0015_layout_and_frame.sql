ALTER TABLE "component_instances" ADD COLUMN "parent_position" integer;--> statement-breakpoint
ALTER TABLE "component_instances" ADD COLUMN "slot" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "is_frame" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "pages_site_frame_unique" ON "pages" USING btree ("site_id") WHERE "pages"."is_frame";