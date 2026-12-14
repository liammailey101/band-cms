CREATE TABLE "design_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"created_by" uuid,
	"suggestion" text NOT NULL,
	"file_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'working' NOT NULL,
	"reply" text,
	"failure" text,
	"before" jsonb,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "design_steps" ADD CONSTRAINT "design_steps_session_id_design_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."design_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_steps" ADD CONSTRAINT "design_steps_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "design_steps_session_number" ON "design_steps" USING btree ("session_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "design_steps_one_working" ON "design_steps" USING btree ("session_id") WHERE status = 'working';