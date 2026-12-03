CREATE TABLE "skill_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"page_id" integer NOT NULL,
	"path" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "deliveries" ADD COLUMN "request_key" text;--> statement-breakpoint
ALTER TABLE "template_steps" ADD COLUMN "parallel" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "template_steps" ADD COLUMN "cadence" text DEFAULT 'apos_conclusao' NOT NULL;--> statement-breakpoint
ALTER TABLE "skill_files" ADD CONSTRAINT "skill_files_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skill_files_path" ON "skill_files" USING btree ("page_id","path");--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_request_key_unique" UNIQUE("request_key");