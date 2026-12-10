CREATE TABLE "site_legal" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"owner_name" text DEFAULT '' NOT NULL,
	"contact_email" text DEFAULT '' NOT NULL,
	"postal_address" text DEFAULT '' NOT NULL,
	"other_services" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_legal" ADD CONSTRAINT "site_legal_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;