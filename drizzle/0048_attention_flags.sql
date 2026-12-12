CREATE TABLE "attention_checks" (
	"artist_id" uuid NOT NULL,
	"source_kind" text NOT NULL,
	"rules_version" integer NOT NULL,
	CONSTRAINT "attention_checks_artist_id_source_kind_pk" PRIMARY KEY("artist_id","source_kind")
);
--> statement-breakpoint
CREATE TABLE "attention_dirty" (
	"source_kind" text NOT NULL,
	"source_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	CONSTRAINT "attention_dirty_source_kind_source_id_pk" PRIMARY KEY("source_kind","source_id")
);
--> statement-breakpoint
CREATE TABLE "attention_flags" (
	"source_kind" text NOT NULL,
	"source_id" uuid NOT NULL,
	"artist_id" uuid NOT NULL,
	CONSTRAINT "attention_flags_source_kind_source_id_pk" PRIMARY KEY("source_kind","source_id")
);
--> statement-breakpoint
CREATE INDEX "attention_dirty_artist" ON "attention_dirty" USING btree ("artist_id","source_kind");--> statement-breakpoint
CREATE INDEX "attention_flags_artist" ON "attention_flags" USING btree ("artist_id","source_kind");