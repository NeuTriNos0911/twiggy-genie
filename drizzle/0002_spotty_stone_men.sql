CREATE TYPE "public"."group_order_status" AS ENUM('OPEN', 'LOCKED', 'PLACED', 'CANCELLED', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."group_participant_approval" AS ENUM('APPROVED', 'PENDING', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."group_participant_role" AS ENUM('HOST', 'PARTICIPANT');--> statement-breakpoint
CREATE TABLE "group_order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_order_id" uuid NOT NULL,
	"participant_user_id" uuid NOT NULL,
	"dish_id" text NOT NULL,
	"quantity" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_items_quantity_check" CHECK ("group_order_items"."quantity" > 0 AND "group_order_items"."quantity" <= 50)
);
--> statement-breakpoint
CREATE TABLE "group_order_participants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_order_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "group_participant_role" DEFAULT 'PARTICIPANT' NOT NULL,
	"approval_status" "group_participant_approval" DEFAULT 'PENDING' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "group_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invite_code" text NOT NULL,
	"host_user_id" uuid NOT NULL,
	"restaurant_id" text NOT NULL,
	"title" text DEFAULT 'Group Order' NOT NULL,
	"status" "group_order_status" DEFAULT 'OPEN' NOT NULL,
	"require_host_approval" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"placed_order_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_orders_version_check" CHECK ("group_orders"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "order_confirmations" ALTER COLUMN "cart_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD COLUMN "group_order_id" uuid;--> statement-breakpoint
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_group_order_id_group_orders_id_fk" FOREIGN KEY ("group_order_id") REFERENCES "public"."group_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_participant_user_id_users_id_fk" FOREIGN KEY ("participant_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order_items" ADD CONSTRAINT "group_order_items_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order_participants" ADD CONSTRAINT "group_order_participants_group_order_id_group_orders_id_fk" FOREIGN KEY ("group_order_id") REFERENCES "public"."group_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_order_participants" ADD CONSTRAINT "group_order_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_host_user_id_users_id_fk" FOREIGN KEY ("host_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_orders" ADD CONSTRAINT "group_orders_placed_order_id_orders_id_fk" FOREIGN KEY ("placed_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "group_items_group_user_dish_unique_idx" ON "group_order_items" USING btree ("group_order_id","participant_user_id","dish_id");--> statement-breakpoint
CREATE INDEX "group_items_group_order_id_idx" ON "group_order_items" USING btree ("group_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_participants_group_user_unique_idx" ON "group_order_participants" USING btree ("group_order_id","user_id");--> statement-breakpoint
CREATE INDEX "group_participants_user_id_idx" ON "group_order_participants" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "group_orders_invite_code_unique_idx" ON "group_orders" USING btree ("invite_code");--> statement-breakpoint
CREATE INDEX "group_orders_host_user_id_idx" ON "group_orders" USING btree ("host_user_id");--> statement-breakpoint
CREATE INDEX "group_orders_expires_at_idx" ON "group_orders" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_group_order_id_group_orders_id_fk" FOREIGN KEY ("group_order_id") REFERENCES "public"."group_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "order_confirmations_group_order_id_idx" ON "order_confirmations" USING btree ("group_order_id");--> statement-breakpoint
ALTER TABLE "order_confirmations" ADD CONSTRAINT "order_confirmations_target_check" CHECK ("order_confirmations"."cart_id" IS NOT NULL OR "order_confirmations"."group_order_id" IS NOT NULL);