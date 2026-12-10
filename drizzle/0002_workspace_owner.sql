ALTER TABLE "staff" ADD COLUMN "is_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Until invitations exist, every Staff account was its Workspace's owner.
UPDATE "staff" SET "is_owner" = true;
