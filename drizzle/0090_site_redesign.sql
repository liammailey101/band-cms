ALTER TABLE "site_wizards" ADD COLUMN "site_id" uuid;--> statement-breakpoint
ALTER TABLE "site_wizards" ADD CONSTRAINT "site_wizards_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "site_wizards_site" ON "site_wizards" USING btree ("site_id");