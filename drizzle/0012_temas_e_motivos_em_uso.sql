ALTER TABLE "deliveries" ADD COLUMN "topic_id" integer;--> statement-breakpoint
ALTER TABLE "delivery_reviews" ADD COLUMN "reason_id" integer;--> statement-breakpoint
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_topic_id_taxonomy_values_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."taxonomy_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delivery_reviews" ADD CONSTRAINT "delivery_reviews_reason_id_taxonomy_values_id_fk" FOREIGN KEY ("reason_id") REFERENCES "public"."taxonomy_values"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
UPDATE "deliveries" d SET "topic_id" = v."id" FROM "taxonomy_values" v WHERE v."taxonomy" = 'tema_treinamento' AND d."topic_id" IS NULL AND lower(trim(d."topic")) = lower(v."label");
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Por que um contrato foi encerrado. Pedido ao encerrar o contrato.' WHERE "key" = 'motivo_encerramento' AND "description" = 'Por que um contrato foi encerrado.';
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Motivo principal das rejeições na conferência de uma parcial.' WHERE "key" = 'motivo_rejeicao' AND "description" = 'Por que um item entregue foi recusado.';
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Assuntos das sessões de treinamento. Sugeridos ao registrar a sessão.' WHERE "key" = 'tema_treinamento' AND "description" = 'Assuntos das sessões de treinamento.';
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Segmento da empresa. Usado na ficha do cliente, nos filtros da carteira e no ICP.' WHERE "key" = 'segmento' AND "description" = 'Segmento da empresa cliente. Usado no cadastro do cliente, nos filtros da carteira e no ICP.';
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Áreas da empresa prospectada. Usado no ICP e no campo Área de cada cargo.' WHERE "key" = 'area' AND "description" = 'Áreas da empresa prospectada, usadas no ICP.';
--> statement-breakpoint
UPDATE "taxonomies" SET "description" = 'Nível hierárquico. Usado no ICP e no campo Senioridade de cada cargo.' WHERE "key" = 'senioridade' AND "description" = 'Nível hierárquico, usado no ICP.';
