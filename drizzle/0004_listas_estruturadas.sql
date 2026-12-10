CREATE TABLE "record_values" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"entity_id" integer NOT NULL,
	"taxonomy" text NOT NULL,
	"value_id" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "title_id" integer;--> statement-breakpoint
ALTER TABLE "taxonomies" ADD COLUMN "nested" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "taxonomies" ADD COLUMN "fields" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "taxonomies" ADD COLUMN "applies_to" text;--> statement-breakpoint
ALTER TABLE "taxonomy_values" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "taxonomy_values" ADD COLUMN "aliases" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "taxonomy_values" ADD COLUMN "attrs" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "record_values" ADD CONSTRAINT "record_values_taxonomy_taxonomies_key_fk" FOREIGN KEY ("taxonomy") REFERENCES "public"."taxonomies"("key") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "record_values" ADD CONSTRAINT "record_values_value_id_taxonomy_values_id_fk" FOREIGN KEY ("value_id") REFERENCES "public"."taxonomy_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "record_value_per_list" ON "record_values" USING btree ("entity","entity_id","taxonomy");--> statement-breakpoint
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_title_id_taxonomy_values_id_fk" FOREIGN KEY ("title_id") REFERENCES "public"."taxonomy_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "taxonomy_values" SET "parent_id" = NULL WHERE "parent_id" IS NOT NULL AND "parent_id" NOT IN (SELECT "id" FROM "taxonomy_values");--> statement-breakpoint
ALTER TABLE "taxonomy_values" ADD CONSTRAINT "taxonomy_values_parent_id_taxonomy_values_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."taxonomy_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "taxonomies" SET "nested" = true WHERE "key" IN ('segmento', 'regiao', 'area');--> statement-breakpoint
UPDATE "taxonomies" SET "fields" = '[{"key":"area","label":"Área","type":"lista","list":"area"},{"key":"senioridade","label":"Senioridade","type":"lista","list":"senioridade"}]'::jsonb WHERE "key" = 'cargo' AND "fields" = '[]'::jsonb;--> statement-breakpoint
UPDATE "contacts" c SET "title_id" = v."id" FROM "taxonomy_values" v WHERE v."taxonomy" = 'cargo' AND c."title_id" IS NULL AND lower(trim(c."title")) = lower(v."label");--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Tamanho da empresa por número de funcionários. Usado na ficha do cliente e no ICP.' WHERE "key" = 'porte' AND "description" = 'Tamanho da empresa por número de funcionários.';--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Regiões com os estados dentro delas. Usado no ICP.' WHERE "key" = 'regiao' AND "description" = 'Estados e regiões usados no ICP.';--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Por qual canal o cliente chegou. Usado na ficha do cliente.' WHERE "key" = 'origem_conta' AND "description" = 'Por qual canal o cliente chegou.';--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Cargos das pessoas dos clientes e de quem a Echo prospecta. Cada cargo tem área e senioridade. Usado nos contatos e no ICP.' WHERE "key" = 'cargo' AND "description" = 'Cargos de quem a Echo prospecta, usados no ICP.';
