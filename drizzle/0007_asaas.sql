ALTER TABLE "accounts" ADD COLUMN "asaas_customer_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_asaas" ON "ledger_entries" USING btree ("external_id") WHERE "ledger_entries"."origin" = 'asaas';--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_asaas_customer_id_unique" UNIQUE("asaas_customer_id");