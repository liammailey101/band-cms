CREATE TYPE "public"."ai_purchase_kind" AS ENUM('creator');--> statement-breakpoint
CREATE TYPE "public"."ai_purchase_status" AS ENUM('pending', 'paid', 'free');--> statement-breakpoint
CREATE TABLE "ai_purchase_asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"asked_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_purchases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"kind" "ai_purchase_kind" NOT NULL,
	"status" "ai_purchase_status" NOT NULL,
	"checkout_id" text,
	"started_by" uuid,
	"active_from" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_purchases_checkout_id_unique" UNIQUE("checkout_id")
);
--> statement-breakpoint
ALTER TABLE "ai_purchase_asks" ADD CONSTRAINT "ai_purchase_asks_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_purchase_asks" ADD CONSTRAINT "ai_purchase_asks_asked_by_staff_id_fk" FOREIGN KEY ("asked_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_purchases" ADD CONSTRAINT "ai_purchases_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_purchases" ADD CONSTRAINT "ai_purchases_started_by_staff_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_purchase_asks_site_time" ON "ai_purchase_asks" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_purchases_site" ON "ai_purchases" USING btree ("site_id");