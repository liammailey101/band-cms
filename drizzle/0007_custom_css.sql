CREATE TABLE "custom_css_attempts" (
	"site_id" uuid NOT NULL,
	"staff_id" uuid NOT NULL,
	"css" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "custom_css_attempts_site_id_staff_id_pk" PRIMARY KEY("site_id","staff_id")
);
--> statement-breakpoint
ALTER TABLE "theme_versions" ADD COLUMN "custom_css" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "custom_css_attempts" ADD CONSTRAINT "custom_css_attempts_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "custom_css_attempts" ADD CONSTRAINT "custom_css_attempts_staff_id_staff_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;