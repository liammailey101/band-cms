CREATE TABLE "mrr_snapshots" (
	"month" text PRIMARY KEY NOT NULL,
	"mrr_pence" integer NOT NULL,
	"paying_workspaces" integer NOT NULL,
	"billed_standard" integer NOT NULL,
	"billed_plus" integer NOT NULL,
	"billed_pro" integer NOT NULL,
	"taken_at" timestamp with time zone DEFAULT now() NOT NULL
);
