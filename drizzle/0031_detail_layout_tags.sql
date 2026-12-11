DROP INDEX "pages_site_detail_unique";--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "detail_tag" text;--> statement-breakpoint
CREATE UNIQUE INDEX "pages_site_detail_unique" ON "pages" USING btree ("site_id","detail_of",coalesce("detail_tag", '')) WHERE "pages"."detail_of" is not null;