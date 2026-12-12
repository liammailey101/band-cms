CREATE TABLE "media_usage" (
	"media_id" uuid NOT NULL,
	"source_kind" text NOT NULL,
	"source_id" uuid NOT NULL,
	CONSTRAINT "media_usage_media_id_source_kind_source_id_pk" PRIMARY KEY("media_id","source_kind","source_id")
);
--> statement-breakpoint
ALTER TABLE "media_usage" ADD CONSTRAINT "media_usage_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_usage_source" ON "media_usage" USING btree ("source_kind","source_id");