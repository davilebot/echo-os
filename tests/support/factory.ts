/*
 * Bases fictícias para os testes. Tudo passa pelas mesmas ações que as telas usam,
 * então o teste exercita o caminho real (validação, rotinas, financeiro).
 */
import { and, asc, eq, inArray } from 'drizzle-orm';

import { db } from '@/db';
import * as s from '@/db/schema';
import { todayISO } from '@/lib/format';

let counter = 0;
const fakeCnpj = () => `${Date.now() % 1e8}`.padStart(8, '0') + `${++counter}`.padStart(4, '0') + '99';

export async function personId(email: string) {
  const [row] = await db.select({ id: s.people.id }).from(s.people).where(eq(s.people.email, email));
  return row.id;
}

export async function serviceId(shortName: string) {
  const [row] = await db.select({ id: s.services.id }).from(s.services).where(eq(s.services.shortName, shortName));
  return row.id;
}

/** Cria um cliente fictício com contrato ativo e os serviços pedidos. Precisa de alguém da diretoria logado. */
export async function newClient(opts: { name?: string; ownerEmail: string; services: Array<{ shortName: string; cents: number; ownerEmail?: string }>; startOn?: string; endOn?: string }) {
  const { createClient } = await import('@/app/(app)/account-actions');
  const name = opts.name ?? `Cliente fictício ${++counter}`;
  const items = [];
  for (const sv of opts.services) {
    items.push({ serviceId: await serviceId(sv.shortName), amountCents: sv.cents, billing: 'mensal' as const, ownerId: sv.ownerEmail ? await personId(sv.ownerEmail) : null });
  }
  try {
    const result = await createClient({
      tradeName: name,
      cnpj: fakeCnpj(),
      city: 'Curitiba',
      uf: 'PR',
      segmentId: null,
      ownerId: await personId(opts.ownerEmail),
      contract: { startOn: opts.startOn ?? todayISO(), endOn: opts.endOn ?? '', autoRenew: false, billingDay: 10, loyaltyMonths: null, adjustIndex: null, adjustMonth: null, documentUrl: '' },
      items,
    });
    throw new Error(`createClient não redirecionou: ${JSON.stringify(result)}`);
  } catch (e) {
    const to = (e as { redirectTo?: string }).redirectTo;
    if (!to) throw e;
    const accountId = Number(to.match(/clientes\/(\d+)/)![1]);
    return { accountId, name };
  }
}

/** Tarefas da conta, em ordem de criação, com a categoria do status. */
export async function tasksOf(accountId: number) {
  return db
    .select({ id: s.tasks.id, title: s.tasks.title, dueOn: s.tasks.dueOn, category: s.statuses.category, stepId: s.tasks.templateStepId, occurrence: s.tasks.occurrence, assigneeId: s.tasks.assigneeId, projectId: s.tasks.projectId })
    .from(s.tasks)
    .innerJoin(s.projects, eq(s.projects.id, s.tasks.projectId))
    .innerJoin(s.statuses, eq(s.statuses.id, s.tasks.statusId))
    .where(eq(s.projects.accountId, accountId))
    .orderBy(asc(s.tasks.id));
}

export async function openTasksOf(accountId: number) {
  return (await tasksOf(accountId)).filter((t) => ['a_fazer', 'em_andamento', 'bloqueado'].includes(t.category));
}

/** Marca todos os itens obrigatórios do checklist, para a tarefa poder ser concluída. */
export async function checkAll(taskId: number) {
  await db.update(s.checklistItems).set({ doneAt: new Date() }).where(and(eq(s.checklistItems.taskId, taskId)));
}

export async function accountIdByName(tradeName: string) {
  const [row] = await db.select({ id: s.accounts.id }).from(s.accounts).innerJoin(s.organizations, eq(s.organizations.id, s.accounts.organizationId)).where(eq(s.organizations.tradeName, tradeName));
  return row.id;
}

export { inArray };
