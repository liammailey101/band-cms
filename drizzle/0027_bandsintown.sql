CREATE TABLE "bandsintown_connections" (
	"artist_id" uuid PRIMARY KEY NOT NULL,
	"bandsintown_artist" text NOT NULL,
	"api_key_encrypted" text NOT NULL,
	"publish_new" boolean DEFAULT true NOT NULL,
	"seen_event_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_sync_error" text,
	"last_sync_counts" jsonb,
	"connected_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gigs" ADD COLUMN "bandsintown_id" text;--> statement-breakpoint
ALTER TABLE "gigs" ADD COLUMN "bandsintown_fields" jsonb;--> statement-breakpoint
ALTER TABLE "gigs" ADD COLUMN "bandsintown_pending" jsonb;--> statement-breakpoint
ALTER TABLE "bandsintown_connections" ADD CONSTRAINT "bandsintown_connections_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bandsintown_connections" ADD CONSTRAINT "bandsintown_connections_connected_by_staff_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "gigs_artist_bandsintown_unique" ON "gigs" USING btree ("artist_id","bandsintown_id");