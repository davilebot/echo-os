import 'server-only';

import { eq, inArray, sql } from 'drizzle-orm';

import { db } from '@/db';
import { contractItems, deliveredItems, deliveries, deliveryTypes, projects, taskTypes, tasks } from '@/db/schema';

/**
 * O que a tarefa entrega e quanto falta. Uma tarefa entrega quando o tipo dela
 * aponta para um tipo de entrega e o projeto está ligado a um item de contrato.
 * O volume do ciclo vem do item do contrato; cada tarefa de entrega é um ciclo.
 */
export async function deliveryContext(taskId: number) {
  const [row] = await db
    .select({ type: deliveryTypes, contractItemId: projects.contractItemId, accountId: projects.accountId, volume: contractItems.volumePerCycle })
    .from(tasks)
    .innerJoin(taskTypes, eq(taskTypes.id, tasks.typeId))
    .innerJoin(deliveryTypes, eq(deliveryTypes.id, taskTypes.deliveryTypeId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(contractItems, eq(contractItems.id, projects.contractItemId))
    .where(eq(tasks.id, taskId));
  if (!row?.contractItemId || !row.accountId) return null;
  const done = await deliveredByTask([taskId]);
  return { type: row.type, contractItemId: row.contractItemId, accountId: row.accountId, volume: row.volume, delivered: done.get(taskId)?.total ?? 0, count: done.get(taskId)?.count ?? 0 };
}

/** Quantidade de cada entrega: o declarado ou, se vieram as empresas, as que não foram rejeitadas. */
export async function deliveredByTask(taskIds: number[]) {
  const out = new Map<number, { total: number; count: number }>();
  if (!taskIds.length) return out;
  const rows = await db
    .select({ taskId: deliveries.taskId, declared: deliveries.declaredQty, items: sql<number>`count(${deliveredItems.id}) filter (where ${deliveredItems.status} <> 'rejeitado')`.mapWith(Number) })
    .from(deliveries)
    .leftJoin(deliveredItems, eq(deliveredItems.deliveryId, deliveries.id))
    .where(inArray(deliveries.taskId, taskIds))
    .groupBy(deliveries.id);
  for (const r of rows) {
    const prev = out.get(r.taskId) ?? { total: 0, count: 0 };
    out.set(r.taskId, { total: prev.total + (r.declared ?? r.items), count: prev.count + 1 });
  }
  return out;
}

/** O que impede concluir uma tarefa de entrega. Nulo quando pode concluir. */
export async function deliveryBlocker(taskId: number): Promise<string | null> {
  const ctx = await deliveryContext(taskId);
  if (!ctx) return null;
  if (!ctx.count) return ctx.type.tracksItems ? `Registre a entrega (${ctx.type.unit}) antes de concluir.` : `Registre a ${ctx.type.name.toLowerCase()} realizada antes de concluir.`;
  if (ctx.volume && ctx.delivered < ctx.volume) return `Faltam ${ctx.volume - ctx.delivered} ${ctx.type.unit} para fechar o volume do ciclo (${ctx.volume}).`;
  return null;
}

