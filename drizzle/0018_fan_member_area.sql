CREATE TABLE "fan_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"fan_id" uuid NOT NULL,
	"email" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "presale_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"artist_id" uuid NOT NULL,
	"title" text NOT NULL,
	"code" text NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"link" text,
	"show_until" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "last_member_number" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "fans" ADD COLUMN "member_number" integer;--> statement-breakpoint
UPDATE "fans" SET "member_number" = numbered.n FROM (SELECT "id", row_number() OVER (PARTITION BY "artist_id" ORDER BY "created_at", "id") AS n FROM "fans") AS numbered WHERE "fans"."id" = numbered."id";--> statement-breakpoint
UPDATE "artists" SET "last_member_number" = counted.n FROM (SELECT "artist_id", count(*) AS n FROM "fans" GROUP BY "artist_id") AS counted WHERE "artists"."id" = counted."artist_id";--> statement-breakpoint
ALTER TABLE "fans" ALTER COLUMN "member_number" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "fans" ADD COLUMN "invited_by_fan_id" uuid;--> statement-breakpoint
ALTER TABLE "fan_invites" ADD CONSTRAINT "fan_invites_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fan_invites" ADD CONSTRAINT "fan_invites_fan_id_fans_id_fk" FOREIGN KEY ("fan_id") REFERENCES "public"."fans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "presale_codes" ADD CONSTRAINT "presale_codes_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "fan_invites_artist_email" ON "fan_invites" USING btree ("artist_id","email");--> statement-breakpoint
CREATE INDEX "fan_invites_fan_created" ON "fan_invites" USING btree ("fan_id","created_at");--> statement-breakpoint
CREATE INDEX "presale_codes_artist" ON "presale_codes" USING btree ("artist_id");--> statement-breakpoint
ALTER TABLE "fans" ADD CONSTRAINT "fans_invited_by_fan_id_fans_id_fk" FOREIGN KEY ("invited_by_fan_id") REFERENCES "public"."fans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "fans_artist_member_number" ON "fans" USING btree ("artist_id","member_number");