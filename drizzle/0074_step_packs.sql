ALTER TYPE "public"."ai_purchase_kind" ADD VALUE 'steps';--> statement-breakpoint
ALTER TABLE "design_steps" ADD COLUMN "pack_id" uuid;--> statement-breakpoint
ALTER TABLE "design_steps" ADD CONSTRAINT "design_steps_pack_id_ai_purchases_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."ai_purchases"("id") ON DELETE set null ON UPDATE no action;