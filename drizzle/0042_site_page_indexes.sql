CREATE INDEX "artist_roles_artist" ON "artist_roles" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "artists_workspace" ON "artists" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "component_instances_page_position" ON "component_instances" USING btree ("page_id","position");--> statement-breakpoint
CREATE INDEX "custom_css_attempts_staff" ON "custom_css_attempts" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "enquiries_site" ON "enquiries" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "fan_sessions_fan" ON "fan_sessions" USING btree ("fan_id");--> statement-breakpoint
CREATE INDEX "fan_sign_in_links_artist" ON "fan_sign_in_links" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "fan_sign_in_links_site" ON "fan_sign_in_links" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "fan_story_photos_artist" ON "fan_story_photos" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "media_tag_suggestions_artist" ON "media_tag_suggestions" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "preview_links_page" ON "preview_links" USING btree ("page_id");--> statement-breakpoint
CREATE INDEX "sign_in_links_staff" ON "sign_in_links" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX "sites_artist" ON "sites" USING btree ("artist_id");--> statement-breakpoint
CREATE INDEX "staff_sessions_staff" ON "staff_sessions" USING btree ("staff_id");