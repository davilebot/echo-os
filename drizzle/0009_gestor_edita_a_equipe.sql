-- O gestor edita as contas de quem se reporta a ele (empresa, contatos, listas), como já vê.
UPDATE "permissions" SET "scope" = 'subordinados'
WHERE "resource" = 'conta' AND "action" = 'editar' AND "scope" = 'proprio'
  AND "role_id" IN (SELECT "id" FROM "roles" WHERE "key" = 'gestor');
