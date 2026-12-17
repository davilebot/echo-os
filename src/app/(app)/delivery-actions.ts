'use server';

import { and, eq, inArray } from 'drizzle-orm';
import { revalidatePath } from 'next/cache';

import { db } from '@/db';
import { auditLog, deliveredItems, deliveries, deliveryReviews, organizations, tasks, taxonomyValues } from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { deliveryContext } from '@/lib/deliveries';
import { shortDate, todayISO } from '@/lib/format';
import { icpOnDate } from '@/lib/icp';
import { findValue } from '@/lib/lists';
import { openCycleOnFirstDelivery } from '@/lib/routine-engine';
import { getMe } from '@/lib/session';

type Result = { ok: true } | { ok: false; error: string };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

async function canWork(taskId: number) {
  const me = await getMe();
  const [task] = await db.select({ projectId: tasks.projectId }).from(tasks).where(eq(tasks.id, taskId));
  const visible = await visibleProjectIds(me);
  return { me, ok: Boolean(task) && (visible === 'all' || visible.includes(task.projectId)) };
}

/** Uma linha por empresa: CNPJ e, se quiser, o nome depois (separado por ; , tab ou espaço). */
function parseCompanies(text: string) {
  const rows: Array<{ cnpj: string; name: string }> = [];
  const bad: number[] = [];
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const match = line.trim().match(/^([\d./-]{14,18})[\s;,\t]*(.*)$/);
    const cnpj = match?.[1].replace(/\D/g, '') ?? '';
    if (cnpj.length !== 14) bad.push(i + 1);
    else if (!rows.some((r) => r.cnpj === cnpj)) rows.push({ cnpj, name: match![2].trim() });
  });
  return { rows, bad };
}

/**
 * Registra uma parcial. A parcial fica presa ao ICP que valia na data da entrega,
 * inclusive quando é registrada depois. Com a lista de CNPJs, a quantidade é a
 * lista; sem ela, vale a quantidade informada.
 */
/** Tema escrito na sessão: se casar com a lista Temas de treinamento (nome ou apelido), fica ligado a ele. */
async function topicId(topic: string | undefined) {
  if (!topic?.trim()) return null;
  const temas = await db.select().from(taxonomyValues).where(eq(taxonomyValues.taxonomy, 'tema_treinamento'));
  return findValue(temas, topic)?.id ?? null;
}

export async function recordDelivery(taskId: number, input: { deliveredOn: string; quantity: number | null; link: string; companies: string; topic?: string; requestKey?: string }): Promise<Result> {
  const { me, ok } = await canWork(taskId);
  if (!ok) return { ok: false, error: 'Sem acesso a esta tarefa.' };
  const ctx = await deliveryContext(taskId);
  if (!ctx) return { ok: false, error: 'Esta tarefa não é uma entrega de um serviço contratado.' };
  if (!ISO.test(input.deliveredOn)) return { ok: false, error: 'Informe a data da entrega.' };
  if (input.link && !/^https?:\/\//.test(input.link)) return { ok: false, error: 'O link precisa começar com http.' };
  // Sessão e outras entregas que não contam itens: uma por registro, com tema.
  const counted = ctx.type.tracksItems;
  const { rows, bad } = counted ? parseCompanies(input.companies) : { rows: [], bad: [] };
  if (bad.length) return { ok: false, error: `CNPJ inválido na linha ${bad.join(', ')}. Use 14 números por linha.` };
  const quantity = counted ? input.quantity : 1;
  if (!rows.length && !(quantity && quantity > 0)) return { ok: false, error: `Informe a quantidade de ${ctx.type.unit} ou cole a lista de CNPJs.` };
  if (!counted && !input.topic?.trim()) return { ok: false, error: 'Diga o tema tratado.' };
  const icp = ctx.type.requiresIcp ? await icpOnDate(ctx.accountId, input.deliveredOn) : null;
  if (ctx.type.requiresIcp && !icp) return { ok: false, error: `Não há ICP aprovado valendo em ${shortDate(input.deliveredOn)}. Aprove o ICP antes de registrar a entrega.` };

  const first = ctx.count === 0;
  const saved = await db.transaction(async (tx) => {
    // Clique duplo ou reenvio do mesmo formulário: a chave repetida não grava de novo.
    const [delivery] = await tx
      .insert(deliveries)
      .values({ taskId, contractItemId: ctx.contractItemId, typeId: ctx.type.id, icpVersionId: icp?.id ?? null, deliveredOn: input.deliveredOn, declaredQty: rows.length ? null : quantity, link: input.link.trim() || null, topic: input.topic?.trim() || null, topicId: await topicId(input.topic), requestKey: input.requestKey || null, deliveredById: me.id })
      .onConflictDoNothing({ target: deliveries.requestKey })
      .returning({ id: deliveries.id });
    if (!delivery) return false;
    if (rows.length) {
      const known = await tx.select({ id: organizations.id, cnpj: organizations.cnpj }).from(organizations).where(inArray(organizations.cnpj, rows.map((r) => r.cnpj)));
      const missing = rows.filter((r) => !known.some((k) => k.cnpj === r.cnpj));
      const created = missing.length ? await tx.insert(organizations).values(missing.map((r) => ({ cnpj: r.cnpj, tradeName: r.name || r.cnpj }))).returning({ id: organizations.id, cnpj: organizations.cnpj }) : [];
      await tx.insert(deliveredItems).values([...known, ...created].map((o) => ({ deliveryId: delivery.id, organizationId: o.id })));
    }
    await tx.insert(auditLog).values({ entityType: 'tarefa', entityId: taskId, field: 'entrega', after: (rows.length || quantity) as never, actorId: me.id });
    return true;
  });
  if (!saved) return { ok: true };
  // A primeira parcial pode abrir o próximo ciclo (cadência "após a primeira parcial").
  if (first) await openCycleOnFirstDelivery(db, taskId, input.deliveredOn, me.id);
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Conferência interna de uma parcial: quantas passaram e quantas não. Conferir de novo substitui. */
export async function reviewDelivery(deliveryId: number, input: { approved: number; rejected: number; note: string; reasonId?: number | null }): Promise<Result> {
  const [delivery] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId));
  if (!delivery) return { ok: false, error: 'Entrega não encontrada.' };
  const { me, ok } = await canWork(delivery.taskId);
  if (!ok) return { ok: false, error: 'Sem acesso a esta entrega.' };
  if (![input.approved, input.rejected].every((n) => Number.isInteger(n) && n >= 0) || input.approved + input.rejected === 0) return { ok: false, error: 'Informe quantas foram aprovadas e quantas rejeitadas.' };
  const reasonId = input.rejected > 0 ? (input.reasonId ?? null) : null;
  if (reasonId) {
    const [ok] = await db.select({ id: taxonomyValues.id }).from(taxonomyValues).where(and(eq(taxonomyValues.id, reasonId), eq(taxonomyValues.taxonomy, 'motivo_rejeicao')));
    if (!ok) return { ok: false, error: 'Escolha o motivo da lista.' };
  }
  const today = todayISO();
  await db.transaction(async (tx) => {
    await tx.delete(deliveryReviews).where(and(eq(deliveryReviews.deliveryId, deliveryId)));
    await tx.insert(deliveryReviews).values({ deliveryId, reviewerId: me.id, reviewedOn: today, approved: input.approved, rejected: input.rejected, reasonId, note: input.note.trim() || null });
  });
  revalidatePath('/', 'layout');
  return { ok: true };
}

/** Desfaz uma parcial ou sessão registrada por engano, enquanto a tarefa está aberta. */
export async function removeDelivery(deliveryId: number): Promise<Result> {
  const [delivery] = await db.select().from(deliveries).where(eq(deliveries.id, deliveryId));
  if (!delivery) return { ok: false, error: 'Entrega não encontrada.' };
  const { me, ok } = await canWork(delivery.taskId);
  if (!ok) return { ok: false, error: 'Sem acesso a esta entrega.' };
  const [task] = await db.select({ completedAt: tasks.completedAt }).from(tasks).where(eq(tasks.id, delivery.taskId));
  if (task?.completedAt) return { ok: false, error: 'A tarefa já foi concluída. Reabra a tarefa para mexer nas entregas.' };
  await db.transaction(async (tx) => {
    await tx.delete(deliveryReviews).where(eq(deliveryReviews.deliveryId, deliveryId));
    await tx.delete(deliveredItems).where(eq(deliveredItems.deliveryId, deliveryId));
    await tx.delete(deliveries).where(eq(deliveries.id, deliveryId));
    await tx.insert(auditLog).values({ entityType: 'tarefa', entityId: delivery.taskId, field: 'entrega_desfeita', before: (delivery.declaredQty ?? delivery.topic) as never, actorId: me.id });
  });
  revalidatePath('/', 'layout');
  return { ok: true };
}
