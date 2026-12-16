-- Idempotente de propósito. Num banco novo (main com o PR 15) as 0007 a 0009 já rodaram e aqui
-- entram o Asaas e o handoff. No banco que já rodava esta branch (antigas 0007_asaas, 0008_handoff
-- e 0009_handoff_pdf aplicadas) o drizzle pula as 0007 a 0009 do PR 15, porque são mais antigas que
-- a última aplicada; então elas são repetidas aqui no fim, também sem efeito onde já existem.
CREATE TABLE IF NOT EXISTS "handoffs" (
	"id" serial PRIMARY KEY NOT NULL,
	"autentique_document_id" text NOT NULL,
	"title" text NOT NULL,
	"signed_on" date NOT NULL,
	"signers" jsonb NOT NULL,
	"extracted" jsonb,
	"signed_url" text,
	"status" text DEFAULT 'pendente' NOT NULL,
	"account_id" integer,
	"contract_id" integer,
	"billing" jsonb,
	"asaas_error" text,
	"decided_by_id" integer,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "handoffs_autentique_document_id_unique" UNIQUE("autentique_document_id")
);
--> statement-breakpoint
ALTER TABLE "handoffs" ADD COLUMN IF NOT EXISTS "signed_url" text;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN IF NOT EXISTS "asaas_customer_id" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN IF NOT EXISTS "asaas_subscription_id" text;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_decided_by_id_people_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ledger_asaas" ON "ledger_entries" USING btree ("external_id") WHERE "ledger_entries"."origin" = 'asaas';--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "accounts" ADD CONSTRAINT "accounts_asaas_customer_id_unique" UNIQUE("asaas_customer_id");
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;--> statement-breakpoint
-- Repetição das 0007 a 0009 do PR 15 (sem efeito onde já rodaram).
ALTER TABLE "template_steps" ADD COLUMN IF NOT EXISTS "wait_for_step_id" integer;--> statement-breakpoint
UPDATE "template_steps" g SET "wait_for_step_id" = r."id", "delay_days" = 2
FROM "project_templates" gt, "template_steps" r, "project_templates" rt
WHERE g."template_id" = gt."id" AND gt."audience" = 'gestor' AND g."title" = 'Revisar a primeira entrega com o responsável'
  AND r."template_id" = rt."id" AND rt."audience" = 'responsavel' AND rt."service_id" = gt."service_id" AND r."title" = 'Entregar a lista do ciclo'
  AND g."wait_for_step_id" IS NULL;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'template_steps' AND column_name = 'icp_role') THEN
		ALTER TABLE "template_steps" ADD COLUMN "icp_role" text;
		UPDATE "template_steps" SET "icp_role" = 'aprovar' WHERE "kind" = 'decisao' AND "title" ILIKE '%aprov%' AND "title" ~* '\mICP\M';
		UPDATE "template_steps" SET "icp_role" = 'montar' WHERE "kind" = 'passo' AND "icp_role" IS NULL AND "title" ~* '\mICP\M';
	END IF;
END $$;--> statement-breakpoint
UPDATE "permissions" SET "scope" = 'subordinados'
WHERE "resource" = 'conta' AND "action" = 'editar' AND "scope" = 'proprio'
  AND "role_id" IN (SELECT "id" FROM "roles" WHERE "key" = 'gestor');
