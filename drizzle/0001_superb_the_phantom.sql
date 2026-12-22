CREATE TYPE "public"."conversation_state" AS ENUM('DISCOVERY', 'CART_READY', 'AWAITING_CONFIRMATION', 'AWAITING_HIGH_VALUE_ACKNOWLEDGEMENT', 'ORDER_PLACED');--> statement-breakpoint
ALTER TABLE "conversation_messages" ADD COLUMN "metadata_json" jsonb;--> statement-breakpoint
ALTER TABLE "conversation_sessions" ADD COLUMN "state" "conversation_state" DEFAULT 'DISCOVERY' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_sessions" ADD COLUMN "state_json" jsonb DEFAULT '{}'::jsonb NOT NULL;