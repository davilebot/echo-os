ALTER TABLE "template_steps" ADD COLUMN "icp_role" text;--> statement-breakpoint
-- Dados que já existem: antes a ligação era pelo título da tarefa; agora fica marcada no passo.
UPDATE "template_steps" SET "icp_role" = 'aprovar' WHERE "kind" = 'decisao' AND "title" ILIKE '%aprov%' AND "title" ~* '\mICP\M';--> statement-breakpoint
UPDATE "template_steps" SET "icp_role" = 'montar' WHERE "kind" = 'passo' AND "icp_role" IS NULL AND "title" ~* '\mICP\M';
