import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { recordDelivery, reviewDelivery } from '@/app/(app)/delivery-actions';
import { approveIcp, openIcpDraft, saveIcpDraft } from '@/app/(app)/icp-actions';
import { answerDecision, completeTask } from '@/app/(app)/task-actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { DAVI, LUIZ, RAFAEL, actAs } from '../support/actor';
import { checkAll, newClient, tasksOf } from '../support/factory';

/** Cliente de Leads com 100 empresas por ciclo, rotina andada até a entrega da lista. */
async function readyToDeliver(opts: { icpFrom?: string } = {}) {
  await actAs(DAVI);
  const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }] });
  const [project] = await db.select().from(s.projects).where(eq(s.projects.accountId, accountId));
  await db.update(s.contractItems).set({ volumePerCycle: 100 }).where(eq(s.contractItems.id, project.contractItemId!));
  const [org] = await db.select({ id: s.accounts.organizationId }).from(s.accounts).where(eq(s.accounts.id, accountId));
  const [contact] = await db.insert(s.contacts).values({ organizationId: org.id, name: 'Cliente que aprova' }).returning();
  await db.insert(s.accountContacts).values({ accountId, contactId: contact.id, roles: ['aprovador_icp'] });

  await actAs(LUIZ);
  if (opts.icpFrom) {
    const { versionId } = await openIcpDraft(accountId, '');
    await saveIcpDraft(versionId!, { criteria: { segmento: { incluir: 'Software para empresas' } }, grayArea: '', contactsPerCompany: null, reason: '' });
    await approveIcp(versionId!, { contactId: contact.id, approvedOn: opts.icpFrom, effectiveOn: opts.icpFrom, evidenceUrl: '' });
  }
  const tasks = await tasksOf(accountId);
  for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
    const t = tasks.find((x) => x.title === title)!;
    await checkAll(t.id);
    expect(await completeTask(t.id)).toEqual({ ok: true });
  }
  await answerDecision(tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!.id, 'sim');
  const list = (await tasksOf(accountId)).find((t) => t.title === 'Entregar a lista do ciclo')!;
  await checkAll(list.id);
  return { accountId, taskId: list.id };
}

const cnpjs = (n: number, start = 0) => Array.from({ length: n }, (_, i) => `${String(70_000_000 + start + i).padStart(8, '0')}000199;Empresa ${start + i}`).join('\n');

describe('entregas parciais', () => {
  it('a revisão do gestor da primeira entrega só aparece quando a entrega é concluída', async () => {
    const review = 'Revisar a primeira entrega com o responsável';
    const { accountId, taskId } = await readyToDeliver({ icpFrom: '2026-11-01' });
    expect((await tasksOf(accountId)).map((t) => t.title)).not.toContain(review);
    expect(await recordDelivery(taskId, { deliveredOn: '2026-11-10', quantity: 100, link: '', companies: '' })).toEqual({ ok: true });
    expect(await completeTask(taskId)).toEqual({ ok: true });
    expect((await tasksOf(accountId)).map((t) => t.title)).toContain(review);
  });

  it('sem ICP aprovado valendo na data, não registra', async () => {
    const { taskId } = await readyToDeliver();
    const r = await recordDelivery(taskId, { deliveredOn: '2026-12-01', quantity: 40, link: '', companies: '' });
    expect(r.ok).toBe(false);
  });

  it('o mesmo envio repetido, inclusive ao mesmo tempo, grava uma parcial só', async () => {
    const { taskId } = await readyToDeliver({ icpFrom: '2026-11-01' });
    const input = { deliveredOn: '2026-11-10', quantity: null, link: '', companies: cnpjs(5, 500), requestKey: 'form-abc' };
    const results = await Promise.all([recordDelivery(taskId, input), recordDelivery(taskId, input)]);
    expect(results).toEqual([{ ok: true }, { ok: true }]);
    expect(await recordDelivery(taskId, input)).toEqual({ ok: true });
    const rows = await db.select().from(s.deliveries).where(eq(s.deliveries.taskId, taskId));
    expect(rows).toHaveLength(1);
    expect(await db.select().from(s.deliveredItems).where(eq(s.deliveredItems.deliveryId, rows[0].id))).toHaveLength(5);
  });

  it('parcial fica presa ao ICP da data, e o saldo do ciclo trava a conclusão', async () => {
    const { taskId } = await readyToDeliver({ icpFrom: '2026-11-01' });
    expect((await completeTask(taskId)).ok).toBe(false);
    expect(await recordDelivery(taskId, { deliveredOn: '2026-11-10', quantity: 40, link: '', companies: '' })).toEqual({ ok: true });
    const blocked = await completeTask(taskId);
    expect(blocked).toMatchObject({ ok: false });
    expect((blocked as { error: string }).error).toContain('Faltam 60');
    expect(await recordDelivery(taskId, { deliveredOn: '2026-11-20', quantity: null, link: 'https://drive.exemplo/lista.xlsx', companies: cnpjs(60) })).toEqual({ ok: true });
    expect(await completeTask(taskId)).toEqual({ ok: true });
    const rows = await db.select().from(s.deliveries).where(eq(s.deliveries.taskId, taskId));
    expect(rows.every((d) => d.icpVersionId !== null)).toBe(true);
  });

  it('a mesma empresa colada duas vezes conta uma vez, e CNPJ inválido é recusado', async () => {
    const { taskId } = await readyToDeliver({ icpFrom: '2026-11-01' });
    const dup = `${cnpjs(2)}\n${cnpjs(1)}`;
    expect(await recordDelivery(taskId, { deliveredOn: '2026-11-10', quantity: null, link: '', companies: dup })).toEqual({ ok: true });
    const [d] = await db.select().from(s.deliveries).where(eq(s.deliveries.taskId, taskId));
    expect((await db.select().from(s.deliveredItems).where(eq(s.deliveredItems.deliveryId, d.id))).length).toBe(2);
    expect((await recordDelivery(taskId, { deliveredOn: '2026-11-10', quantity: null, link: '', companies: '123' })).ok).toBe(false);
  });

  it('conferência interna registra aprovadas e rejeitadas, e só quem vê o cliente confere', async () => {
    const { taskId } = await readyToDeliver({ icpFrom: '2026-11-01' });
    await recordDelivery(taskId, { deliveredOn: '2026-11-10', quantity: 40, link: '', companies: '' });
    const [d] = await db.select().from(s.deliveries).where(eq(s.deliveries.taskId, taskId));
    await actAs(RAFAEL);
    expect((await reviewDelivery(d.id, { approved: 38, rejected: 2, note: '' })).ok).toBe(false);
    await actAs(DAVI);
    expect(await reviewDelivery(d.id, { approved: 38, rejected: 2, note: 'Duas fora do segmento' })).toEqual({ ok: true });
    expect(await reviewDelivery(d.id, { approved: 39, rejected: 1, note: '' })).toEqual({ ok: true });
    const reviews = await db.select().from(s.deliveryReviews).where(eq(s.deliveryReviews.deliveryId, d.id));
    expect(reviews.map((r) => r.approved)).toEqual([39]);
    // Motivo principal vem da lista Motivos de rejeição; de outra lista é recusado.
    const [fora] = await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.label, 'Fora do ICP'));
    const [bloqueio] = await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.taxonomy, 'motivo_bloqueio')).limit(1);
    expect((await reviewDelivery(d.id, { approved: 39, rejected: 1, note: '', reasonId: bloqueio.id })).ok).toBe(false);
    expect(await reviewDelivery(d.id, { approved: 39, rejected: 1, note: '', reasonId: fora.id })).toEqual({ ok: true });
    expect((await db.select().from(s.deliveryReviews).where(eq(s.deliveryReviews.deliveryId, d.id)))[0].reasonId).toBe(fora.id);
  });
});
