import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { updateContract } from '@/app/(app)/account-actions';
import { saveContact, updateCompany } from '@/app/(app)/company-actions';
import { addListValue, createList, deleteList, mergeListValues, updateListStructure, updateListValue } from '@/app/(app)/list-actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { DAVI, LUIZ, actAs } from '../support/actor';
import { accountIdByName } from '../support/factory';

const valueId = async (taxonomy: string, label: string) => (await db.select({ id: s.taxonomyValues.id }).from(s.taxonomyValues).where(and(eq(s.taxonomyValues.taxonomy, taxonomy), eq(s.taxonomyValues.label, label))))[0]?.id;
const blankCompany = { legalName: '', cnpj: '', city: '', uf: '', site: '', linkedin: '', segmentId: null, sizeId: null, originId: null, custom: {} };

describe('listas estruturadas', () => {
  it('apelido barra a mesma grafia de novo, sem olhar acento nem caixa', async () => {
    await actAs(DAVI);
    const r = await addListValue('cargo', 'dir. comercial');
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain('apelido de "Diretor comercial"');
    expect((await addListValue('cargo', 'diretor  COMERCIAL')).ok).toBe(false);
  });

  it('mesclar leva contatos, ICP e campos de outras listas, e o nome antigo vira apelido', async () => {
    await actAs(DAVI);
    const head = await valueId('cargo', 'Head de vendas');
    const diretor = await valueId('cargo', 'Diretor comercial');
    const before = await db.select().from(s.contacts).where(eq(s.contacts.titleId, head));
    expect(before.length).toBeGreaterThan(0);
    expect(await mergeListValues(head, diretor)).toEqual({ ok: true });
    expect(await valueId('cargo', 'Head de vendas')).toBeUndefined();
    const after = await db.select().from(s.contacts).where(eq(s.contacts.titleId, diretor));
    expect(after.map((c) => c.id)).toEqual(expect.arrayContaining(before.map((c) => c.id)));
    const [row] = await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.id, diretor));
    expect(row.aliases).toContain('Head de vendas');
    // Mesclar áreas atualiza a Área guardada em cada cargo.
    const comercial = await valueId('area', 'Comercial');
    const marketing = await valueId('area', 'Marketing');
    expect(await mergeListValues(marketing, comercial)).toEqual({ ok: true });
    const [gm] = await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.id, await valueId('cargo', 'Gerente de marketing')));
    expect(gm.attrs.area).toBe(comercial);
    // Valores de listas diferentes não se mesclam.
    expect((await mergeListValues(comercial, diretor)).ok).toBe(false);
  });

  it('valor dentro de outro não forma ciclo, e campo de lista só aceita valor daquela lista', async () => {
    await actAs(DAVI);
    const industria = await valueId('segmento', 'Indústria');
    const saude = await valueId('segmento', 'Saúde');
    expect(await updateListValue(saude, { description: '', aliases: [], parentId: industria, attrs: {} })).toEqual({ ok: true });
    expect((await updateListValue(industria, { description: '', aliases: [], parentId: saude, attrs: {} })).ok).toBe(false);
    const sul = await valueId('regiao', 'Sul');
    const ceo = await valueId('cargo', 'CEO');
    expect((await updateListValue(ceo, { description: 'Quem manda', aliases: ['Presidente'], parentId: null, attrs: { area: sul } })).ok).toBe(false);
    expect(await updateListValue(ceo, { description: 'Quem manda', aliases: ['Presidente'], parentId: null, attrs: { area: await valueId('area', 'Diretoria') } })).toEqual({ ok: true });
  });

  it('estado e região são listas separadas: cada UF aponta para a sua região', async () => {
    const [pr] = await db.select().from(s.taxonomyValues).where(and(eq(s.taxonomyValues.taxonomy, 'estado'), eq(s.taxonomyValues.label, 'PR')));
    expect(pr.attrs.regiao).toBe(await valueId('regiao', 'Sul'));
    expect(await valueId('regiao', 'PR')).toBeUndefined();
    expect((await db.select().from(s.taxonomyValues).where(eq(s.taxonomyValues.taxonomy, 'estado'))).length).toBe(27);
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    expect((await updateCompany(horizonte, { ...blankCompany, tradeName: 'Horizonte Estúdio', uf: 'XX' })).ok).toBe(false);
  });

  it('lista criada vira campo da empresa e não sai de lá enquanto alguém usa', async () => {
    await actAs(DAVI);
    const { key } = await createList({ name: 'Canais de venda', description: '' });
    expect(await updateListStructure(key!, { nested: false, fields: [], appliesTo: 'empresa' })).toEqual({ ok: true });
    await addListValue(key!, 'Parceiro');
    const parceiro = await valueId(key!, 'Parceiro');
    const horizonte = await accountIdByName('Horizonte Estúdio');
    expect(await updateCompany(horizonte, { ...blankCompany, tradeName: 'Horizonte Estúdio', uf: 'pr', custom: { [key!]: parceiro } })).toEqual({ ok: true });
    const chosen = await db.select().from(s.recordValues).where(eq(s.recordValues.taxonomy, key!));
    expect(chosen.map((c) => c.valueId)).toEqual([parceiro]);
    expect((await updateListStructure(key!, { nested: false, fields: [], appliesTo: 'contato' })).ok).toBe(false);
    expect((await deleteList(key!)).ok).toBe(false);
  });

  it('quem cuida da conta cadastra pessoa com cargo da lista; segmento de outra lista é recusado', async () => {
    await actAs(LUIZ);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    const ceo = await valueId('cargo', 'CEO');
    const ok = await saveContact(horizonte, { id: null, name: 'Rita Nova', title: 'presidente', email: 'rita@exemplo.com', phone: '', linkedin: '', roles: ['decisor'], primary: true, custom: {} });
    expect(ok).toEqual({ ok: true });
    const [rita] = await db.select().from(s.contacts).where(eq(s.contacts.name, 'Rita Nova'));
    // "Presidente" virou apelido de CEO num teste acima (os testes do arquivo dividem a base).
    expect(rita.titleId).toBe(ceo);
    expect(rita.title).toBe('presidente');
    await saveContact(horizonte, { id: rita.id, name: 'Rita Nova', title: 'Coordenadora de growth', email: '', phone: '', linkedin: '', roles: [], primary: true, custom: {} });
    const [solta] = await db.select().from(s.contacts).where(eq(s.contacts.id, rita.id));
    expect([solta.title, solta.titleId]).toEqual(['Coordenadora de growth', null]);
    const primaries = await db.select().from(s.accountContacts).where(and(eq(s.accountContacts.accountId, horizonte), eq(s.accountContacts.primary, true)));
    expect(primaries.map((p) => p.contactId)).toEqual([rita.id]);
    expect((await updateCompany(horizonte, { ...blankCompany, tradeName: 'Horizonte Estúdio', segmentId: ceo })).ok).toBe(false);
  });

  it('encerrar contrato pede o motivo da lista de encerramento', async () => {
    await actAs(DAVI);
    const [c] = await db.select().from(s.contracts).where(eq(s.contracts.status, 'ativo')).limit(1);
    const input = { startOn: c.startOn, endOn: c.endOn ?? '', autoRenew: c.autoRenew, billingDay: c.billingDay, loyaltyMonths: c.loyaltyMonths, adjustIndex: c.adjustIndex, adjustMonth: c.adjustMonth, documentUrl: c.documentUrl ?? '', status: 'encerrado' as const };
    expect(await updateContract(c.id, input)).toMatchObject({ ok: false, error: 'Diga por que o contrato foi encerrado.' });
    expect(await updateContract(c.id, { ...input, reasonId: await valueId('motivo_rejeicao', 'Duplicada') })).toMatchObject({ ok: false });
    const preco = await valueId('motivo_encerramento', 'Preço');
    expect(await updateContract(c.id, { ...input, reasonId: preco })).toEqual({ ok: true });
    const [change] = await db.select().from(s.contractChanges).where(and(eq(s.contractChanges.contractId, c.id), eq(s.contractChanges.kind, 'encerramento')));
    expect(change.reasonId).toBe(preco);
  });
});
