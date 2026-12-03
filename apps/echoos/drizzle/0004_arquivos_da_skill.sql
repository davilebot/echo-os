CREATE TABLE "skill_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"page_id" integer NOT NULL,
	"path" text NOT NULL,
	"size" integer NOT NULL,
	"content" "bytea" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "skill_files" ADD CONSTRAINT "skill_files_page_id_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "skill_files_path" ON "skill_files" USING btree ("page_id","path");