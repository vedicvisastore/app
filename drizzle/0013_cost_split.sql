ALTER TABLE "products" ADD COLUMN "original_cost" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "other_cost" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Existing cost becomes the original price (PoP); other costs (POC) start at 0, so cost = PoP + POC holds.
UPDATE "products" SET "original_cost" = "cost", "other_cost" = 0;