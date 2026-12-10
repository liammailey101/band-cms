CREATE TABLE "artist_profiles" (
	"artist_id" uuid PRIMARY KEY NOT NULL,
	"short_bio" text DEFAULT '' NOT NULL,
	"long_bio" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"genre" text DEFAULT '' NOT NULL,
	"logo" uuid,
	"hero_images" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"social_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"supporter_links" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"press_photos" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tech_rider" uuid,
	"booking" jsonb DEFAULT '{"name":"","email":"","phone":""}'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lineup_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"name" text NOT NULL,
	"role" text DEFAULT '' NOT NULL,
	"photo" uuid,
	"bio" text DEFAULT '' NOT NULL,
	"current" boolean DEFAULT true NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "press_quotes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"outlet" text NOT NULL,
	"quote" text NOT NULL,
	"link" text,
	"date" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artist_profiles" ADD CONSTRAINT "artist_profiles_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist_profiles" ADD CONSTRAINT "artist_profiles_logo_media_id_fk" FOREIGN KEY ("logo") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist_profiles" ADD CONSTRAINT "artist_profiles_tech_rider_media_id_fk" FOREIGN KEY ("tech_rider") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lineup_members" ADD CONSTRAINT "lineup_members_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lineup_members" ADD CONSTRAINT "lineup_members_photo_media_id_fk" FOREIGN KEY ("photo") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "press_quotes" ADD CONSTRAINT "press_quotes_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "lineup_members_artist_position" ON "lineup_members" USING btree ("artist_id","position");--> statement-breakpoint
CREATE INDEX "press_quotes_artist_date" ON "press_quotes" USING btree ("artist_id","date");