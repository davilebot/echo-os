CREATE TABLE "handoffs" (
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
ALTER TABLE "accounts" ADD COLUMN "asaas_customer_id" text;--> statement-breakpoint
ALTER TABLE "contracts" ADD COLUMN "asaas_subscription_id" text;--> statement-breakpoint
ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_contract_id_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contracts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "handoffs" ADD CONSTRAINT "handoffs_decided_by_id_people_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_asaas" ON "ledger_entries" USING btree ("external_id") WHERE "ledger_entries"."origin" = 'asaas';--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_asaas_customer_id_unique" UNIQUE("asaas_customer_id");