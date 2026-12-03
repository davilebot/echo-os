import { describe, expect, it } from 'vitest';

import { completeTask } from '@/app/(app)/task-actions';
import { DAVI, LUIZ, actAs } from '../support/actor';
import { checkAll, newClient, openTasksOf, tasksOf } from '../support/factory';

async function leadsClient() {
  await actAs(DAVI);
  return newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }] });
}

describe('rotina do serviço', () => {
  it('o serviço entra no contrato e a rotina cria as primeiras tarefas até a primeira decisão', async () => {
    const { accountId } = await leadsClient();
    const titles = (await tasksOf(accountId)).map((t) => t.title);
    expect(titles).toContain('Fazer o kickoff com o cliente');
    expect(titles).toContain('O cliente aprovou o ICP?');
    expect(titles).not.toContain('Entregar a lista do ciclo');
  });

  it('não deixa concluir com item obrigatório do checklist aberto', async () => {
    const { accountId } = await leadsClient();
    await actAs(LUIZ);
    const kickoff = (await tasksOf(accountId)).find((t) => t.title === 'Fazer o kickoff com o cliente')!;
    const result = await completeTask(kickoff.id);
    expect(result.ok).toBe(false);
  });

  it('responder a mesma decisão duas vezes ao mesmo tempo não duplica o próximo passo', async () => {
    const { accountId } = await leadsClient();
    await actAs(LUIZ);
    const { answerDecision } = await import('@/app/(app)/task-actions');
    const tasks = await tasksOf(accountId);
    for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
      const t = tasks.find((x) => x.title === title)!;
      await checkAll(t.id);
      await completeTask(t.id);
    }
    const decision = tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!;
    await Promise.all([answerDecision(decision.id, 'sim'), answerDecision(decision.id, 'sim')]);
    await completeTask(decision.id);
    const lists = (await tasksOf(accountId)).filter((t) => t.title === 'Entregar a lista do ciclo');
    expect(lists.length).toBe(1);
  });

  it('o "não" de uma decisão volta para o passo indicado', async () => {
    const { accountId } = await leadsClient();
    await actAs(LUIZ);
    const { answerDecision } = await import('@/app/(app)/task-actions');
    const tasks = await tasksOf(accountId);
    for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
      const t = tasks.find((x) => x.title === title)!;
      await checkAll(t.id);
      expect(await completeTask(t.id)).toEqual({ ok: true });
    }
    const decision = tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!;
    expect(await answerDecision(decision.id, 'nao')).toEqual({ ok: true });
    const open = await openTasksOf(accountId);
    expect(open.filter((t) => t.title.startsWith('Montar o ICP')).length).toBe(1);
  });
});
