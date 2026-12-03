ALTER TABLE "deliveries" ADD COLUMN "request_key" text;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_request_key_unique" UNIQUE("request_key");