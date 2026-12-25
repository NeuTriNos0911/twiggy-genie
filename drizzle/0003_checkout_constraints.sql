ALTER TABLE "carts" ADD COLUMN "stated_allergens" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "carts" ADD COLUMN "order_budget_paise" integer;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_order_budget_check" CHECK ("carts"."order_budget_paise" IS NULL OR "carts"."order_budget_paise" > 0);