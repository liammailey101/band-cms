CREATE TABLE "platform_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"platform_staff_id" uuid,
	"actor_name" text NOT NULL,
	"workspace_id" uuid,
	"workspace_name" text,
	"kind" text NOT NULL,
	"summary" text NOT NULL,
	"owner_summary" text,
	"reason" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL
);
--> statement-breakpoint
CREATE INDEX "platform_log_at" ON "platform_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "platform_log_workspace_at" ON "platform_log" USING btree ("workspace_id","at");--> statement-breakpoint
CREATE INDEX "platform_log_staff_at" ON "platform_log" USING btree ("platform_staff_id","at");--> statement-breakpoint
CREATE FUNCTION "platform_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD."at" < now() - interval '6 years' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'The Platform log can''t be changed: entries are kept unchanged for 6 years';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "platform_log_append_only" BEFORE UPDATE OR DELETE ON "platform_log" FOR EACH ROW EXECUTE FUNCTION "platform_log_append_only"();
--> statement-breakpoint
CREATE FUNCTION "platform_log_no_truncate"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'The Platform log can''t be emptied: entries are kept unchanged for 6 years';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "platform_log_no_truncate" BEFORE TRUNCATE ON "platform_log" FOR EACH STATEMENT EXECUTE FUNCTION "platform_log_no_truncate"();
