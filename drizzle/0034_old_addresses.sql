CREATE TABLE "content_old_slugs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"content_type" "content_type" NOT NULL,
	"slug" text NOT NULL,
	"item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "redirects" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "content_old_slugs" ADD CONSTRAINT "content_old_slugs_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_old_slugs_unique" ON "content_old_slugs" USING btree ("artist_id","content_type","slug");