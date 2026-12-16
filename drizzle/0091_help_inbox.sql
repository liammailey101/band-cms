CREATE TYPE "public"."help_status" AS ENUM('new', 'waiting', 'closed');--> statement-breakpoint
CREATE TABLE "help_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"help_request_id" uuid NOT NULL,
	"from_customer" boolean NOT NULL,
	"platform_staff_id" uuid,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "help_requests" ADD COLUMN "status" "help_status" DEFAULT 'new' NOT NULL;--> statement-breakpoint
ALTER TABLE "help_requests" ADD COLUMN "awaiting_since" timestamp with time zone DEFAULT now();--> statement-breakpoint
ALTER TABLE "help_requests" ADD COLUMN "reply_key" text;--> statement-breakpoint
UPDATE "help_requests" SET "status" = 'closed', "awaiting_since" = NULL;--> statement-breakpoint
ALTER TABLE "help_messages" ADD CONSTRAINT "help_messages_help_request_id_help_requests_id_fk" FOREIGN KEY ("help_request_id") REFERENCES "public"."help_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_messages" ADD CONSTRAINT "help_messages_platform_staff_id_platform_staff_id_fk" FOREIGN KEY ("platform_staff_id") REFERENCES "public"."platform_staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "help_messages_request_time" ON "help_messages" USING btree ("help_request_id","created_at");--> statement-breakpoint
CREATE INDEX "help_requests_inbox" ON "help_requests" USING btree ("status","priority","awaiting_since");--> statement-breakpoint
ALTER TABLE "help_requests" ADD CONSTRAINT "help_requests_reply_key_unique" UNIQUE("reply_key");