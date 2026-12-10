-- O gestor passa a ver os clientes, projetos e tarefas de quem se reporta a ele (decisão da diretoria). Configurável em Ajustes > Equipe.
UPDATE "permissions" SET "scope" = 'subordinados'
WHERE "resource" = 'conta' AND "action" = 'ver' AND "scope" = 'proprio'
  AND "role_id" IN (SELECT "id" FROM "roles" WHERE "key" = 'gestor');
