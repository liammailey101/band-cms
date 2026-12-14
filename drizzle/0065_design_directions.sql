CREATE TABLE "design_directions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"template_id" text NOT NULL,
	"css" text NOT NULL,
	"summary" text NOT NULL,
	"mix_request" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "design_sessions" ADD COLUMN "built_direction_id" uuid;--> statement-breakpoint
ALTER TABLE "design_sessions" ADD COLUMN "built_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "design_directions" ADD CONSTRAINT "design_directions_session_id_design_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."design_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "design_directions_session_number" ON "design_directions" USING btree ("session_id","number");