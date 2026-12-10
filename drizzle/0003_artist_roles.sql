CREATE TYPE "public"."artist_role" AS ENUM('designer', 'editor');--> statement-breakpoint
CREATE TABLE "artist_roles" (
	"staff_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	"role" "artist_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artist_roles_staff_id_artist_id_pk" PRIMARY KEY("staff_id","artist_id")
);
--> statement-breakpoint
ALTER TABLE "artist_roles" ADD CONSTRAINT "artist_roles_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist_roles" ADD CONSTRAINT "artist_roles_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;