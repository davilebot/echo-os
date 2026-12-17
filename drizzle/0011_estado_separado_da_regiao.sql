-- Estado e Região eram uma lista só ("Regiões" com SP, PR e também Sul). Agora:
-- Estados guarda as UFs (cada uma com a sua região num campo) e Regiões só as regiões.
-- Nada é apagado: os valores que eram UF mudam de lista com o mesmo id, e o ICP que os usava passa a dizer "estado".
CREATE TEMP TABLE "ufs" ("uf" text, "nome" text, "regiao" text, "pos" int);--> statement-breakpoint
INSERT INTO "ufs" VALUES
('AC', 'Acre', 'Norte', 0),
('AL', 'Alagoas', 'Nordeste', 1),
('AP', 'Amapá', 'Norte', 2),
('AM', 'Amazonas', 'Norte', 3),
('BA', 'Bahia', 'Nordeste', 4),
('CE', 'Ceará', 'Nordeste', 5),
('DF', 'Distrito Federal', 'Centro-Oeste', 6),
('ES', 'Espírito Santo', 'Sudeste', 7),
('GO', 'Goiás', 'Centro-Oeste', 8),
('MA', 'Maranhão', 'Nordeste', 9),
('MT', 'Mato Grosso', 'Centro-Oeste', 10),
('MS', 'Mato Grosso do Sul', 'Centro-Oeste', 11),
('MG', 'Minas Gerais', 'Sudeste', 12),
('PA', 'Pará', 'Norte', 13),
('PB', 'Paraíba', 'Nordeste', 14),
('PR', 'Paraná', 'Sul', 15),
('PE', 'Pernambuco', 'Nordeste', 16),
('PI', 'Piauí', 'Nordeste', 17),
('RJ', 'Rio de Janeiro', 'Sudeste', 18),
('RN', 'Rio Grande do Norte', 'Nordeste', 19),
('RS', 'Rio Grande do Sul', 'Sul', 20),
('RO', 'Rondônia', 'Norte', 21),
('RR', 'Roraima', 'Norte', 22),
('SC', 'Santa Catarina', 'Sul', 23),
('SP', 'São Paulo', 'Sudeste', 24),
('SE', 'Sergipe', 'Nordeste', 25),
('TO', 'Tocantins', 'Norte', 26);--> statement-breakpoint
INSERT INTO "taxonomies" ("key", "name", "description", "system", "position", "nested", "fields")
VALUES ('estado', 'Estados', 'As UFs. O cliente tem um estado na ficha; cada estado diz a que região pertence. Usado na ficha e no ICP.', true, 2, false, '[{"key":"regiao","label":"Região","type":"lista","list":"regiao"}]'::jsonb)
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
UPDATE "taxonomy_values" v SET "taxonomy" = 'estado', "parent_id" = NULL, "label" = u."uf"
FROM "ufs" u WHERE v."taxonomy" = 'regiao' AND upper(trim(v."label")) = u."uf";--> statement-breakpoint
UPDATE "icp_criteria" c SET "dimension" = 'estado' FROM "taxonomy_values" v WHERE v."id" = c."value_id" AND v."taxonomy" = 'estado' AND c."dimension" = 'regiao';--> statement-breakpoint
UPDATE "taxonomy_values" SET "parent_id" = NULL WHERE "taxonomy" = 'regiao';--> statement-breakpoint
UPDATE "taxonomies" SET "nested" = false, "description" = 'Grupos de estados, como Sul e Sudeste. Só para o ICP: o cliente tem estado, e a região vem dele.' WHERE "key" = 'regiao';--> statement-breakpoint
INSERT INTO "taxonomy_values" ("taxonomy", "label", "position")
SELECT 'regiao', r."regiao", 100 + min(r."pos") FROM "ufs" r
WHERE NOT EXISTS (SELECT 1 FROM "taxonomy_values" v WHERE v."taxonomy" = 'regiao' AND lower(v."label") = lower(r."regiao"))
GROUP BY r."regiao";--> statement-breakpoint
INSERT INTO "taxonomy_values" ("taxonomy", "label", "position")
SELECT 'estado', u."uf", u."pos" FROM "ufs" u ON CONFLICT ("taxonomy", "label") DO NOTHING;--> statement-breakpoint
UPDATE "taxonomy_values" v SET "position" = u."pos",
  "description" = coalesce(v."description", u."nome"),
  "aliases" = CASE WHEN u."nome" = ANY(v."aliases") THEN v."aliases" ELSE array_append(v."aliases", u."nome") END,
  "attrs" = CASE WHEN v."attrs" ? 'regiao' THEN v."attrs" ELSE v."attrs" || jsonb_build_object('regiao', r."id") END
FROM "ufs" u, "taxonomy_values" r
WHERE v."taxonomy" = 'estado' AND v."label" = u."uf" AND r."taxonomy" = 'regiao' AND lower(r."label") = lower(u."regiao");--> statement-breakpoint
UPDATE "organizations" SET "uf" = upper(trim("uf")) WHERE "uf" IS NOT NULL AND "uf" <> upper(trim("uf"));--> statement-breakpoint
DROP TABLE "ufs";
