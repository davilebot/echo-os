ALTER TABLE "template_steps" ADD COLUMN "wait_for_step_id" integer;--> statement-breakpoint
-- Rotina padrão de Leads: a revisão da primeira entrega espera a entrega acontecer e vence 2 dias depois dela.
UPDATE "template_steps" g SET "wait_for_step_id" = r."id", "delay_days" = 2
FROM "project_templates" gt, "template_steps" r, "project_templates" rt
WHERE g."template_id" = gt."id" AND gt."audience" = 'gestor' AND g."title" = 'Revisar a primeira entrega com o responsável'
  AND r."template_id" = rt."id" AND rt."audience" = 'responsavel' AND rt."service_id" = gt."service_id" AND r."title" = 'Entregar a lista do ciclo'
  AND g."wait_for_step_id" IS NULL;
