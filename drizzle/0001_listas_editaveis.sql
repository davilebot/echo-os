CREATE TABLE "taxonomies" (
	"key" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"system" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task_types" ADD COLUMN "key" text;--> statement-breakpoint
INSERT INTO "taxonomies" ("key", "name", "description", "system", "position") VALUES
	('segmento', 'Segmentos', 'Segmento da empresa cliente. Usado no cadastro do cliente, nos filtros da carteira e no ICP.', true, 0),
	('porte', 'Portes', 'Tamanho da empresa por número de funcionários.', true, 1),
	('regiao', 'Regiões', 'Estados e regiões usados no ICP.', true, 2),
	('origem_conta', 'Origens de cliente', 'Por qual canal o cliente chegou.', true, 3),
	('motivo_saude', 'Motivos de saúde', 'Motivo de um sinal de atenção ou risco na conta.', true, 4),
	('tipo_interacao', 'Tipos de interação', 'Como foi o contato registrado com o cliente.', true, 5),
	('motivo_encerramento', 'Motivos de encerramento', 'Por que um contrato foi encerrado.', true, 6),
	('cargo', 'Cargos', 'Cargos de quem a Echo prospecta, usados no ICP.', true, 7),
	('area', 'Áreas', 'Áreas da empresa prospectada, usadas no ICP.', true, 8),
	('senioridade', 'Senioridades', 'Nível hierárquico, usado no ICP.', true, 9),
	('motivo_rejeicao', 'Motivos de rejeição', 'Por que um item entregue foi recusado.', true, 10),
	('tema_treinamento', 'Temas de treinamento', 'Assuntos das sessões de treinamento.', true, 11),
	('motivo_bloqueio', 'Motivos de bloqueio', 'Por que uma tarefa está parada.', true, 12)
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
INSERT INTO "taxonomies" ("key", "name", "system", "position") SELECT DISTINCT "taxonomy", "taxonomy", true, 100 FROM "taxonomy_values" ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
UPDATE "task_types" SET "key" = 'tarefa' WHERE "name" = 'Tarefa';--> statement-breakpoint
UPDATE "task_types" SET "key" = 'decisao' WHERE "name" = 'Decisão';--> statement-breakpoint
ALTER TABLE "taxonomy_values" ADD CONSTRAINT "taxonomy_values_taxonomy_taxonomies_key_fk" FOREIGN KEY ("taxonomy") REFERENCES "public"."taxonomies"("key") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "task_types" ADD CONSTRAINT "task_types_key_unique" UNIQUE("key");