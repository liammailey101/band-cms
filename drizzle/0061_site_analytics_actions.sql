CREATE TABLE "analytics_actions" (
	"site_id" uuid NOT NULL,
	"day" date NOT NULL,
	"action" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_actions_site_id_day_action_pk" PRIMARY KEY("site_id","day","action")
);
--> statement-breakpoint
CREATE TABLE "analytics_social_visits" (
	"site_id" uuid NOT NULL,
	"day" date NOT NULL,
	"post_id" uuid NOT NULL,
	"network" "social_network" NOT NULL,
	"visits" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "analytics_social_visits_site_id_day_post_id_network_pk" PRIMARY KEY("site_id","day","post_id","network")
);
--> statement-breakpoint
ALTER TABLE "analytics_actions" ADD CONSTRAINT "analytics_actions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_social_visits" ADD CONSTRAINT "analytics_social_visits_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "analytics_social_visits" ADD CONSTRAINT "analytics_social_visits_post_id_social_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."social_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "analytics_social_visits_post" ON "analytics_social_visits" USING btree ("post_id");