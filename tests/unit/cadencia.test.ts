import { describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';

import { recordDelivery } from '@/app/(app)/delivery-actions';
import { approveIcp, openIcpDraft, saveIcpDraft } from '@/app/(app)/icp-actions';
import { answerDecision, completeTask } from '@/app/(app)/task-actions';
import { db } from '@/db';
import { todayISO, workday } from '@/lib/format';
import * as s from '@/db/schema';
import { nextMonthSameDay } from '@/lib/routine-engine';
import { CARLA, DAVI, LUIZ, actAs } from '../support/actor';
import { checkAll, newClient, serviceId, tasksOf } from '../support/factory';

async function setRepeat(cadence: s.Cadence, delayDays: number) {
  const leads = await serviceId('Leads');
  const [routine] = await db.select().from(s.projectTemplates).where(and(eq(s.projectTemplates.serviceId, leads), eq(s.projectTemplates.audience, 'responsavel')));
  await db.update(s.templateSteps).set({ cadence, delayDays }).where(and(eq(s.templateSteps.templateId, routine.id), eq(s.templateSteps.kind, 'repetir')));
}

/** Cliente de Leads com ICP aprovado, rotina até a entrega da lista (ciclo 1). */
async function atListDelivery() {
  await actAs(DAVI);
  const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }] });
  const [org] = await db.select({ id: s.accounts.organizationId }).from(s.accounts).where(eq(s.accounts.id, accountId));
  const [contact] = await db.insert(s.contacts).values({ organizationId: org.id, name: 'Aprovador' }).returning();
  await db.insert(s.accountContacts).values({ accountId, contactId: contact.id });
  await actAs(LUIZ);
  const { versionId } = await openIcpDraft(accountId, '');
  await saveIcpDraft(versionId!, { criteria: { segmento: { incluir: 'Software para empresas' } }, grayArea: '', contactsPerCompany: null, reason: '' });
  await approveIcp(versionId!, { contactId: contact.id, approvedOn: '2026-01-01', effectiveOn: '2026-01-01', evidenceUrl: '' });
  const tasks = await tasksOf(accountId);
  for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
    const t = tasks.find((x) => x.title === title)!;
    await checkAll(t.id);
    await completeTask(t.id);
  }
  await answerDecision(tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!.id, 'sim');
  return { accountId, list: (await tasksOf(accountId)).find((t) => t.title === 'Entregar a lista do ciclo')! };
}

/** Fecha o ciclo: entrega, pergunta, feedback e decisão "não precisa ajuste". */
async function closeCycle(accountId: number, listId: number) {
  await checkAll(listId);
  await recordDelivery(listId, { deliveredOn: '2026-01-15', quantity: 10, link: '', companies: '' });
  expect(await completeTask(listId)).toEqual({ ok: true });
  for (const title of ['Perguntar se deu tudo certo com a lista', 'Recolher o feedback da lista']) {
    const t = (await tasksOf(accountId)).find((x) => x.title === title)!;
    expect(await completeTask(t.id)).toEqual({ ok: true });
  }
  const decision = (await tasksOf(accountId)).find((x) => x.title === 'A lista precisa de ajuste?')!;
  expect(await answerDecision(decision.id, 'nao')).toEqual({ ok: true });
}

describe('cadência do próximo ciclo', () => {
  it('mesmo dia do mês: a próxima lista vence um mês depois da anterior, mesmo com atraso', async () => {
    await setRepeat('mesmo_dia', 0);
    const { accountId, list } = await atListDelivery();
    await closeCycle(accountId, list.id);
    const next = (await tasksOf(accountId)).find((t) => t.title === 'Entregar a lista do ciclo · ciclo 2')!;
    expect(next.dueOn).toBe(workday(nextMonthSameDay(list.dueOn!)));
  });

  it('após a primeira parcial: a primeira entrega já abre o próximo ciclo, uma vez só', async () => {
    await setRepeat('apos_primeira_entrega', 20);
    const { accountId, list } = await atListDelivery();
    await recordDelivery(list.id, { deliveredOn: '2026-01-10', quantity: 5, link: '', companies: '' });
    await recordDelivery(list.id, { deliveredOn: '2026-01-12', quantity: 5, link: '', companies: '' });
    const cycle2 = (await tasksOf(accountId)).filter((t) => t.title === 'Entregar a lista do ciclo · ciclo 2');
    expect(cycle2.length).toBe(1);
    expect(cycle2[0].dueOn).toBe('2026-02-06'); // 10/01 + 20 dias de espera + 7 de prazo da lista
    // Fechar o ciclo 1 depois não cria outro ciclo 2.
    await closeCycle(accountId, list.id);
    expect((await tasksOf(accountId)).filter((t) => t.title === 'Entregar a lista do ciclo · ciclo 2').length).toBe(1);
  });

  it('mês seguinte no mesmo dia respeita mês curto', async () => {
    expect(nextMonthSameDay('2026-01-31')).toBe('2026-02-28');
    expect(nextMonthSameDay('2026-12-10')).toBe('2027-01-10');
    // Conta sempre do primeiro ciclo: 8 meses depois de 15/05 é 15/01, sem escorregar.
    const { monthsLater } = await import('@/lib/routine-engine');
    expect(monthsLater('2027-05-15', 8)).toBe('2028-01-15');
    expect(monthsLater('2027-01-31', 1)).toBe('2027-02-28');
  });
});

describe('passo em paralelo', () => {
  it('a sessão libera o material e a conferência ao mesmo tempo, e a rotina não espera o material', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: CARLA, services: [{ shortName: 'Treinamento', cents: 2_000_00 }] });
    await actAs(CARLA);
    const prep = (await tasksOf(accountId)).find((t) => t.title === 'Preparar a pauta com o cliente')!;
    await checkAll(prep.id);
    await completeTask(prep.id);
    const session = (await tasksOf(accountId)).find((t) => t.title === 'Realizar a sessão de treinamento')!;
    await recordDelivery(session.id, { deliveredOn: '2026-01-05', quantity: null, link: '', companies: '', topic: 'Abertura' });
    expect(await completeTask(session.id)).toEqual({ ok: true });

    const after = await tasksOf(accountId);
    const material = after.find((t) => t.title === 'Enviar o material da sessão')!;
    const ask = after.find((t) => t.title === 'Perguntar se a sessão ajudou')!;
    const today = todayISO(); // o app conta o dia no fuso de São Paulo
    // Prazo de rotina que cai no fim de semana vai para a segunda.
    const plus = (n: number) => workday(new Date(Date.parse(`${today}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10));
    expect(material.dueOn).toBe(plus(1));
    expect(ask.dueOn).toBe(plus(7));

    // Concluir a pergunta segue a rotina mesmo com o material aberto; concluir o material não cria nada.
    const before = after.length;
    expect(await completeTask(material.id)).toEqual({ ok: true });
    expect((await tasksOf(accountId)).length).toBe(before);
    expect(await completeTask(ask.id)).toEqual({ ok: true });
    // A decisão seguinte passa a contar da pergunta, não do material.
    expect((await tasksOf(accountId)).find((t) => t.title === 'Vai ter nova sessão?')!.dueOn).toBe(plus(3));
  });
});

describe('dia útil', () => {
  it('pula feriados móveis: Carnaval, Sexta-feira Santa e Corpus Christi', async () => {
    const { easter } = await import('@/lib/format');
    expect(easter(2026)).toBe('2026-04-05');
    expect(easter(2027)).toBe('2027-03-28');
    expect(workday('2027-02-08')).toBe('2027-02-10'); // segunda e terça de Carnaval
    expect(workday('2026-04-03')).toBe('2026-04-06'); // Sexta-feira Santa, depois o fim de semana
    expect(workday('2026-06-04')).toBe('2026-06-05'); // Corpus Christi
  });
});
