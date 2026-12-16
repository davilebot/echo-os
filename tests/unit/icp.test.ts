import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { approveIcp, discardIcpDraft, openIcpDraft, saveIcpDraft } from '@/app/(app)/icp-actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { icpHistory, icpOnDate } from '@/lib/icp';
import { CARLA, DAVI, LUIZ, actAs } from '../support/actor';
import { accountIdByName, checkAll, newClient, tasksOf } from '../support/factory';
import { completeTask } from '@/app/(app)/task-actions';

const empty = { grayArea: '', contactsPerCompany: null, reason: '' };

async function contactOf(accountId: number) {
  const [row] = await db.select({ id: s.accountContacts.contactId }).from(s.accountContacts).where(eq(s.accountContacts.accountId, accountId)).limit(1);
  return row.id;
}

describe('ICP', () => {
  it('revisar um ICP aprovado pede motivo e parte dos critérios da vigente', async () => {
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    expect((await openIcpDraft(horizonte, '')).ok).toBe(false);
    const opened = await openIcpDraft(horizonte, 'Cliente quer incluir indústria');
    expect(opened.ok).toBe(true);
    const [draft, current] = await icpHistory(horizonte);
    expect(draft.status).toBe('rascunho');
    expect(draft.criteria).toEqual(current.criteria);
    // Abrir de novo devolve o mesmo rascunho.
    expect((await openIcpDraft(horizonte, 'de novo')).versionId).toBe(opened.versionId);
  });

  it('aprovar troca a vigente, guarda quem aprovou e mostra o que mudou', async () => {
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    const { versionId } = await openIcpDraft(horizonte, 'Entrar indústria, tirar varejo');
    const criteria = { segmento: { incluir: 'Indústria de embalagens, Serviços profissionais', excluir: 'Varejo' }, cargo: { incluir: 'dir. comercial' } };
    // Valor fora das listas só entra com confirmação; apelido ("Dir. Comercial") casa sozinho.
    const asked = await saveIcpDraft(versionId!, { ...empty, criteria });
    expect(asked).toMatchObject({ ok: false, missing: [{ key: 'segmento:Indústria de embalagens' }, { key: 'segmento:Varejo' }] });
    expect(await saveIcpDraft(versionId!, { ...empty, criteria, createMissing: ['segmento:Indústria de embalagens', 'segmento:Varejo'] })).toEqual({ ok: true });
    const contactId = await contactOf(horizonte);
    expect(await approveIcp(versionId!, { contactId, approvedOn: '2026-12-01', effectiveOn: '2026-12-02', evidenceUrl: 'https://exemplo.com/email' })).toEqual({ ok: true });
    const history = await icpHistory(horizonte);
    expect(history.filter((v) => v.status === 'vigente').map((v) => v.id)).toEqual([versionId]);
    expect(history[1].status).toBe('substituida');
    expect(history[0].changes!.added).toContainEqual({ dimension: 'segmento', operator: 'incluir', value: 'Indústria de embalagens' });
    // Aprovar duas vezes não passa.
    expect((await approveIcp(versionId!, { contactId, approvedOn: '2026-12-01', effectiveOn: '2026-12-02', evidenceUrl: '' })).ok).toBe(false);
  });

  it('exemplos do rascunho: por nome ou CNPJ, com motivo, e seguem para a próxima versão', async () => {
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    const { versionId } = await openIcpDraft(horizonte, 'Exemplos novos');
    const examples = { entra: 'Metalúrgica Exemplo; mesmo perfil dos melhores clientes\n12.345.678/0001-95; indicada pelo cliente', fica_fora: 'Varejo Qualquer; já é cliente\nmetalúrgica exemplo; repetida, ignora' };
    expect(await saveIcpDraft(versionId!, { ...empty, criteria: { segmento: { incluir: 'Software para empresas' } }, examples })).toEqual({ ok: true });
    // Salvar de novo com o mesmo texto não duplica nada.
    expect(await saveIcpDraft(versionId!, { ...empty, criteria: { segmento: { incluir: 'Software para empresas' } }, examples })).toEqual({ ok: true });
    const [draft] = await icpHistory(horizonte);
    expect(draft.examples).toEqual([
      { verdict: 'entra', name: 'Metalúrgica Exemplo', cnpj: null, reason: 'mesmo perfil dos melhores clientes' },
      { verdict: 'entra', name: '12.345.678/0001-95', cnpj: '12345678000195', reason: 'indicada pelo cliente' },
      { verdict: 'fica_fora', name: 'Varejo Qualquer', cnpj: null, reason: 'já é cliente' },
    ]);
    // Salvar sem mexer nos exemplos mantém os que estão lá.
    await saveIcpDraft(versionId!, { ...empty, criteria: { segmento: { incluir: 'Software para empresas' } } });
    expect((await icpHistory(horizonte))[0].examples).toHaveLength(3);
    await approveIcp(versionId!, { contactId: await contactOf(horizonte), approvedOn: '2026-12-01', effectiveOn: '2026-12-01', evidenceUrl: '' });
    const next = await openIcpDraft(horizonte, 'Próxima');
    const [nextDraft] = await icpHistory(horizonte);
    expect(nextDraft.id).toBe(next.versionId);
    expect(nextDraft.examples.map((e) => e.name)).toEqual(['Metalúrgica Exemplo', '12.345.678/0001-95', 'Varejo Qualquer']);
  });

  it('a versão de uma data é a que estava em uso naquele dia', async () => {
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    const old = await icpOnDate(horizonte, '2099-01-01');
    const { versionId } = await openIcpDraft(horizonte, 'Nova região');
    await saveIcpDraft(versionId!, { ...empty, criteria: { regiao: { incluir: 'Sul' } } });
    await approveIcp(versionId!, { contactId: await contactOf(horizonte), approvedOn: '2099-02-01', effectiveOn: '2099-02-10', evidenceUrl: '' });
    expect((await icpOnDate(horizonte, '2099-02-09'))!.id).toBe(old!.id);
    expect((await icpOnDate(horizonte, '2099-02-10'))!.id).toBe(versionId);
  });

  it('não aprova ICP vazio e descarta rascunho', async () => {
    await actAs(DAVI);
    const aurora = await accountIdByName('Aurora Comercial');
    const { versionId } = await openIcpDraft(aurora, 'Teste');
    await saveIcpDraft(versionId!, { ...empty, criteria: {} });
    expect((await approveIcp(versionId!, { contactId: await contactOf(aurora), approvedOn: '2026-12-01', effectiveOn: '2026-12-01', evidenceUrl: '' })).ok).toBe(false);
    expect(await discardIcpDraft(versionId!)).toEqual({ ok: true });
    expect((await icpHistory(aurora)).some((v) => v.status === 'rascunho')).toBe(false);
  });

  it('quem não vê o cliente não mexe no ICP dele', async () => {
    await actAs(CARLA);
    const aurora = await accountIdByName('Aurora Comercial');
    expect((await openIcpDraft(aurora, 'x')).ok).toBe(false);
  });

  it('aprovar o ICP responde a decisão marcada no passo, mesmo com outro título', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }] });
    const [org] = await db.select({ id: s.accounts.organizationId }).from(s.accounts).where(eq(s.accounts.id, accountId));
    const [contact] = await db.insert(s.contacts).values({ organizationId: org.id, name: 'Quem aprova' }).returning();
    await db.insert(s.accountContacts).values({ accountId, contactId: contact.id, roles: ['aprovador_icp'] });
    await actAs(LUIZ);
    const tasks = await tasksOf(accountId);
    for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
      const t = tasks.find((x) => x.title === title)!;
      await checkAll(t.id);
      await completeTask(t.id);
    }
    const decision = tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!;
    await db.update(s.tasks).set({ title: 'Cliente deu o ok no perfil?' }).where(eq(s.tasks.id, decision.id));
    const { versionId } = await openIcpDraft(accountId, '');
    await saveIcpDraft(versionId!, { ...empty, criteria: { segmento: { incluir: 'Software para empresas' } } });
    expect(await approveIcp(versionId!, { contactId: contact.id, approvedOn: '2026-12-01', effectiveOn: '2026-12-01', evidenceUrl: '' })).toEqual({ ok: true });
    const [row] = await db.select().from(s.tasks).where(eq(s.tasks.id, decision.id));
    expect(row.answer).toBe('sim');
  });

  it('decisão com item obrigatório aberto não fica respondida pela metade, e quem aprova é avisado', async () => {
    await actAs(DAVI);
    const { accountId } = await newClient({ ownerEmail: LUIZ, services: [{ shortName: 'Leads', cents: 3_000_00 }] });
    const [org] = await db.select({ id: s.accounts.organizationId }).from(s.accounts).where(eq(s.accounts.id, accountId));
    const [contact] = await db.insert(s.contacts).values({ organizationId: org.id, name: 'Quem aprova' }).returning();
    await db.insert(s.accountContacts).values({ accountId, contactId: contact.id, roles: ['aprovador_icp'] });
    await actAs(LUIZ);
    const tasks = await tasksOf(accountId);
    for (const title of ['Fazer o kickoff com o cliente', 'Montar o ICP e mandar para aprovação']) {
      const t = tasks.find((x) => x.title === title)!;
      await checkAll(t.id);
      await completeTask(t.id);
    }
    const decision = tasks.find((t) => t.title === 'O cliente aprovou o ICP?')!;
    await db.insert(s.checklistItems).values({ taskId: decision.id, text: 'Anexar o e-mail do cliente', required: true, position: 0 });
    const { versionId } = await openIcpDraft(accountId, '');
    await saveIcpDraft(versionId!, { ...empty, criteria: { segmento: { incluir: 'Software para empresas' } } });
    const r = await approveIcp(versionId!, { contactId: contact.id, approvedOn: '2026-12-01', effectiveOn: '2026-12-01', evidenceUrl: '' });
    expect(r).toMatchObject({ ok: true, warning: expect.stringContaining('obrigatório') });
    const [row] = await db.select().from(s.tasks).where(eq(s.tasks.id, decision.id));
    expect(row.answer).toBeNull();
  });
});
