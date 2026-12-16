import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';

import { discardHandoff, publishHandoff, retryHandoffBilling } from '@/app/(app)/account-actions';
import { POST as autentiqueHook } from '@/app/api/webhooks/autentique/route';
import { POST as asaasHook } from '@/app/api/webhooks/asaas/route';
import { db } from '@/db';
import * as s from '@/db/schema';
import { readContractText } from '@/lib/contract-pdf';
import { nameFromTitle, pendingHandoffs, receiveDocument } from '@/lib/handoff';
import { todayISO } from '@/lib/format';
import { DAVI, LUIZ, actAs } from '../support/actor';
import { personId } from '../support/factory';

/* Autentique e Asaas fictícios: cada chamada é respondida por estas tabelas. */
type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
let docs: Record<string, { name: string; signers: Array<{ name: string; email: string; signedAt: string | null; action?: string }> }> = {};
let asaasFails = false;
let existingSubs: string[] = [];

beforeEach(() => {
  calls = [];
  docs = {};
  asaasFails = false;
  existingSubs = [];
  process.env.AUTENTIQUE_TOKEN = 'token';
  process.env.ASAAS_API_KEY = 'chave';
  process.env.AUTENTIQUE_WEBHOOK_SEGREDO = 'segredo-autentique';
  process.env.ASAAS_WEBHOOK_TOKEN = 'token-asaas-webhook-com-mais-de-32-caracteres';
  vi.stubGlobal('fetch', async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : null;
    calls.push({ url, method, body });
    const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.endsWith('.pdf')) return new Response('não é um PDF');
    if (url.includes('autentique')) {
      const id = /document\(id: "([^"]+)"\)/.exec(body.query)?.[1] ?? '';
      const d = docs[id];
      if (!d) return json({ errors: [{ message: 'not found' }] });
      return json({ data: { document: { id, name: d.name, created_at: '2026-12-01 10:00:00', signatures: d.signers.map((x) => ({ name: x.name, email: x.email, action: { name: x.action ?? 'SIGN' }, signed: x.signedAt ? { created_at: `${x.signedAt} 10:00:00` } : null, user: { name: x.name, email: x.email, phone: null, cpf: null, cnpj: null, company: null } })) } } });
    }
    if (asaasFails && method === 'POST') return json({ errors: [{ description: 'CPF/CNPJ inválido' }] }, 400);
    if (method === 'GET' && url.includes('/subscriptions') && url.includes('status=ACTIVE')) return json({ hasMore: false, data: existingSubs.map((id) => ({ id })) });
    if (method === 'GET') return json({ hasMore: false, data: [] });
    if (url.endsWith('/customers')) return json({ id: `cus_${body.cpfCnpj}` });
    if (url.endsWith('/subscriptions')) return json({ id: 'sub_novo' });
    return json({ id: 'pay_novo' });
  });
});
afterEach(() => vi.unstubAllGlobals());

const signedDoc = (id: string, clientEmail: string) => {
  docs[id] = {
    name: 'EchoConnect - Trimestral Padrão - Padaria Fictícia',
    signers: [
      { name: 'Davi', email: 'davi@demo.echoos', signedAt: '2026-12-02' },
      { name: 'Cliente Fictício', email: clientEmail, signedAt: '2026-12-03' },
      { name: 'Testemunha', email: 'testemunha@exemplo.com', signedAt: null, action: 'WITNESS' },
    ],
  };
};

/* Trecho com o formato do contrato padrão da Echo (dados fictícios). */
const CONTRATO = `CONTRATO DE PRESTAÇÃO DE SERVIÇOS EchoConnect — Plano Trimestral Padrão QUALIFICAÇÃO DAS PARTES CONTRATANTE:
  Razão Social PADARIA FICTÍCIA LTDA CNPJ 11.222.333/0001-81 Endereço Rua A, 10 — Curitiba/PR — CEP 80000-000
  Representante Legal Marta Ribeiro CPF do Representante 111.222.333-44 E-mail marta@padaria.exemplo
  Contato Financeiro Lia Souza — (41) 3000-0000 E-mail para Nota Fiscal nf@padaria.exemplo
  CONTRATADA: Razão Social ECHO HUB LTDA CNPJ 37.602.227/0001-17
  2.1. A meta mensal de entrega é de 150 (cento e cinquenta) leads qualificados
  4.1. O presente contrato entra em vigor na data de sua assinatura e vigorará pelo prazo de 3 (três) meses
  4.2. Findo o prazo inicial, o contrato será automaticamente renovado por iguais períodos
  5.1. a CONTRATANTE pagará à CONTRATADA o valor fixo de R$ 1.848,50 (mil reais) mensais.
  5.2. O pagamento será realizado mensalmente, até o dia 3 (três) de cada mês.
  5.3. O primeiro pagamento será devido até 03/12/2026, 7 (sete) dias após a assinatura.
  5.6. Os valores poderão ser reajustados anualmente pelo IPCA acumulado`;

describe('peças puras', () => {
  it('nome pelo título', () => {
    expect(nameFromTitle('EchoConnect - Trimestral Padrão - Kessler Dimer Balen')).toBe('Kessler Dimer Balen');
    expect(nameFromTitle('EchoConnect - Trimestral Padrão - KAN.GURU (2)')).toBe('KAN.GURU');
  });

  it('lê os campos do contrato padrão', () => {
    expect(readContractText(CONTRATO)).toEqual({
      legalName: 'PADARIA FICTÍCIA LTDA', cnpj: '11222333000181', address: 'Rua A, 10 — Curitiba/PR — CEP 80000-000', city: 'Curitiba', uf: 'PR',
      representative: 'Marta Ribeiro', email: 'marta@padaria.exemplo', financeName: 'Lia Souza', financePhone: '(41) 3000-0000', invoiceEmail: 'nf@padaria.exemplo',
      monthlyCents: 1_848_50, billingDay: 3, firstDueOn: '2026-12-03', months: 3, autoRenew: true, adjustIndex: 'IPCA', leadsPerMonth: 150,
    });
  });

  it('contrato de outro modelo não quebra: o que não acha fica vazio', () => {
    expect(readContractText('Termo de parceria sem tabela')).toMatchObject({ cnpj: null, monthlyCents: null, billingDay: null, autoRenew: false });
  });
});

describe('contrato assinado vira cliente sugerido', () => {
  it('cria uma vez só, ignora testemunha que falta e avisa a diretoria', async () => {
    await actAs(DAVI);
    signedDoc('doc-padaria-1', 'cliente@padaria.exemplo');
    expect(await receiveDocument('doc-padaria-1')).toBe('criado');
    expect(await receiveDocument('doc-padaria-1')).toBe('ja_existe');
    const davi = await personId(DAVI);
    const notes = await db.select().from(s.notifications).where(eq(s.notifications.event, 'contrato_assinado'));
    expect(notes.map((n) => n.personId)).toContain(davi);

    const [h] = await pendingHandoffs();
    // PDF fictício não abre: a sugestão nasce do mesmo jeito, com o nome do título e quem assinou.
    expect(h.prefill).toMatchObject({ tradeName: 'Padaria Fictícia', fromPdf: false, client: { email: 'cliente@padaria.exemplo' } });
  });

  it('documento com assinatura de responsável faltando não vira sugestão', async () => {
    docs['doc-incompleto'] = { name: 'Contrato', signers: [{ name: 'Cliente', email: 'x@y.exemplo', signedAt: null }] };
    expect(await receiveDocument('doc-incompleto')).toBe('incompleto');
  });

  it('publicar cria cliente, contatos e cobrança no Asaas sem duplicar; recusa do Asaas fica para tentar de novo', async () => {
    await actAs(DAVI);
    signedDoc('doc-padaria-2', 'cliente@padaria.exemplo');
    await receiveDocument('doc-padaria-2');
    const [h] = await pendingHandoffs();
    const input = {
      tradeName: 'Padaria Fictícia', cnpj: '11222333000181', city: 'São Paulo', uf: 'SP', segmentId: null, ownerId: await personId(LUIZ),
      contract: { startOn: todayISO(), endOn: '', autoRenew: false, billingDay: 15, loyaltyMonths: null, adjustIndex: null, adjustMonth: null, documentUrl: 'https://os.exemplo/api/autentique/doc-padaria-2' },
      items: [{ serviceId: (await db.select().from(s.services).limit(1))[0].id, amountCents: 2_000_00, billing: 'mensal' as const, ownerId: null }],
    };
    asaasFails = true;
    const r = await publishHandoff(h.id, input, { create: true, billingType: 'BOLETO', firstDueOn: '2027-01-15', email: 'financeiro@padaria.exemplo' });
    expect(r).toMatchObject({ ok: true, asaasError: expect.stringContaining('CPF/CNPJ inválido') });
    if (!r.ok) return;
    expect(await publishHandoff(h.id, input, { create: false, billingType: 'BOLETO', firstDueOn: '', email: '' })).toMatchObject({ ok: false });

    const [contract] = await db.select().from(s.contracts).where(eq(s.contracts.accountId, r.accountId));
    expect(contract.signedOn).toBe('2026-12-03');
    const contacts = await db.select().from(s.accountContacts).where(eq(s.accountContacts.accountId, r.accountId));
    expect(contacts.map((c) => c.roles).flat().sort()).toEqual(['decisor', 'financeiro']);

    asaasFails = false;
    calls = [];
    expect(await retryHandoffBilling(h.id)).toEqual({ ok: true });
    const sub = calls.find((c) => c.url.endsWith('/subscriptions') && c.method === 'POST');
    expect(sub?.body).toMatchObject({ customer: 'cus_11222333000181', value: 2000, nextDueDate: '2027-01-15', cycle: 'MONTHLY', billingType: 'BOLETO', externalReference: `echoos-contrato-${contract.id}` });
    const [after] = await db.select().from(s.contracts).where(eq(s.contracts.id, contract.id));
    expect(after.asaasSubscriptionId).toBe('sub_novo');
    const [account] = await db.select().from(s.accounts).where(eq(s.accounts.id, r.accountId));
    expect(account.asaasCustomerId).toBe('cus_11222333000181');
  });

  it('cliente que já tem assinatura no Asaas: adota a existente e não cobra em dobro', async () => {
    await actAs(DAVI);
    signedDoc('doc-padaria-4', 'antigo@padaria.exemplo');
    await receiveDocument('doc-padaria-4');
    const h = (await pendingHandoffs()).find((x) => x.documentId === 'doc-padaria-4')!;
    existingSubs = ['sub_antiga'];
    const input = {
      tradeName: 'Padaria Antiga', cnpj: '11444777000161', city: 'São Paulo', uf: 'SP', segmentId: null, ownerId: await personId(LUIZ),
      contract: { startOn: todayISO(), endOn: '', autoRenew: false, billingDay: 15, loyaltyMonths: null, adjustIndex: null, adjustMonth: null, documentUrl: '' },
      items: [{ serviceId: (await db.select().from(s.services).limit(1))[0].id, amountCents: 1_000_00, billing: 'mensal' as const, ownerId: null }],
    };
    const r = await publishHandoff(h.id, input, { create: true, billingType: 'BOLETO', firstDueOn: '2027-01-15', email: '' });
    expect(r).toMatchObject({ ok: true, asaasError: null });
    expect(calls.some((c) => c.method === 'POST' && (c.url.endsWith('/subscriptions') || c.url.endsWith('/payments')))).toBe(false);
    if (!r.ok) return;
    const [contract] = await db.select().from(s.contracts).where(eq(s.contracts.accountId, r.accountId));
    expect(contract.asaasSubscriptionId).toBe('sub_antiga');

    existingSubs = ['a', 'b'];
    await db.update(s.contracts).set({ asaasSubscriptionId: null }).where(eq(s.contracts.id, contract.id));
    expect(await retryHandoffBilling(h.id)).toMatchObject({ ok: false });
  });

  it('só a diretoria publica ou descarta', async () => {
    signedDoc('doc-padaria-3', 'outro@padaria.exemplo');
    await receiveDocument('doc-padaria-3');
    const [h] = await db.select().from(s.handoffs).where(eq(s.handoffs.autentiqueDocumentId, 'doc-padaria-3'));
    await actAs(LUIZ);
    expect(await discardHandoff(h.id)).toMatchObject({ ok: false });
    await actAs(DAVI);
    expect(await discardHandoff(h.id)).toEqual({ ok: true });
  });
});

describe('webhooks', () => {
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new Request(url, { method: 'POST', body: JSON.stringify(body), headers });

  it('Autentique: recusa sem a chave e cria a sugestão com ela', async () => {
    signedDoc('doc-webhook', 'webhook@padaria.exemplo');
    const event = { event: { id: 'evt1', type: 'document.finished', data: { id: 'doc-webhook' } } };
    expect((await autentiqueHook(post('https://os.exemplo/api/webhooks/autentique?chave=errada', event))).status).toBe(401);
    const ok = await autentiqueHook(post('https://os.exemplo/api/webhooks/autentique?chave=segredo-autentique', event));
    expect(await ok.json()).toMatchObject({ ok: true, message: 'criado' });
  });

  it('Autentique sem chave de API: o aviso já traz o documento e o link do PDF', async () => {
    delete process.env.AUTENTIQUE_TOKEN;
    const data = {
      id: 'doc-so-aviso', object: 'document', name: 'EchoConnect - Trimestral Padrão - Serraria Fictícia',
      files: { original: 'https://api.autentique.exemplo/o.pdf', signed: 'https://api.autentique.exemplo/assinado.pdf' },
      signatures: [
        { action: 'SIGN', signed: '2026-12-04 09:00:00', user: { name: 'Davi', email: 'davi@demo.echoos', cpf: null, cnpj: null } },
        { action: 'SIGN', signed: '2026-12-05 11:00:00', user: { name: 'Dona Serraria', email: 'DONA@serraria.exemplo', cpf: '111.222.333-44', cnpj: null } },
        { action: 'WITNESS', signed: null, user: { name: 'Testemunha', email: 't@exemplo.com' } },
      ],
    };
    const res = await autentiqueHook(post('https://os.exemplo/api/webhooks/autentique?chave=segredo-autentique', { event: { type: 'document.finished', data } }));
    expect(await res.json()).toMatchObject({ ok: true, message: 'criado' });
    expect(calls.some((c) => c.url.includes('graphql'))).toBe(false);
    expect(calls.map((c) => c.url)).toContain('https://api.autentique.exemplo/assinado.pdf');
    const [h] = await db.select().from(s.handoffs).where(eq(s.handoffs.autentiqueDocumentId, 'doc-so-aviso'));
    expect(h).toMatchObject({ signedOn: '2026-12-05', signedUrl: 'https://api.autentique.exemplo/assinado.pdf' });
    expect(h.signers[1]).toMatchObject({ email: 'dona@serraria.exemplo', cpf: '11122233344' });
  });

  it('Asaas: recusa sem o token', async () => {
    expect((await asaasHook(post('https://os.exemplo/api/webhooks/asaas', { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1' } }))).status).toBe(401);
  });
});
