import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { and, eq } from 'drizzle-orm';

import { db } from '@/db';
import * as s from '@/db/schema';
import { linkAsaasNow, saveEntry } from '@/app/(app)/financeiro/actions';
import { syncAsaas, type AsaasPayment } from '@/lib/asaas';
import { ensureGenerated, listEntries, monthKey } from '@/lib/finance';
import { addDays, todayISO } from '@/lib/format';
import { DAVI, actAs } from '../support/actor';
import { accountIdByName } from '../support/factory';

/* Asaas fictício: a resposta de cada lista sai destas variáveis. */
let customers: Array<{ id: string; name: string; cpfCnpj: string }> = [];
let payments: AsaasPayment[] = [];

beforeEach(() => {
  process.env.ASAAS_API_KEY = 'chave-de-teste';
  vi.stubGlobal('fetch', async (url: string) => {
    const data = url.includes('/customers') ? customers : payments;
    return new Response(JSON.stringify({ hasMore: false, data }), { status: 200 });
  });
});
afterEach(() => vi.unstubAllGlobals());

const today = todayISO();
const byExternal = async (id: string) => (await db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.origin, 'asaas'), eq(s.ledgerEntries.externalId, id))))[0];
const liveSettlements = async (entryId: number) => (await db.select().from(s.settlements).where(eq(s.settlements.entryId, entryId))).filter((x) => !x.reversedAt);

describe('sincronização com o Asaas', () => {
  it('liga pelo CNPJ, traz pago e vencido de verdade, troca o previsto e não duplica', async () => {
    const davi = await actAs(DAVI);
    await ensureGenerated([monthKey(today)], davi.id);
    const horizonte = await accountIdByName('Horizonte Estúdio');
    customers = [
      { id: 'cus_h', name: 'Horizonte Estúdio', cpfCnpj: '12.345.678/0001-90' },
      { id: 'cus_x', name: 'Cliente só do Asaas', cpfCnpj: '11122233344' },
    ];
    const late = addDays(today, -40);
    payments = [
      { id: 'pay_pago', customer: 'cus_h', value: 1000, netValue: 990.01, status: 'RECEIVED', dueDate: today, paymentDate: today },
      { id: 'pay_atrasado', customer: 'cus_h', value: 1000, netValue: 990, status: 'OVERDUE', dueDate: late },
      { id: 'pay_outro', customer: 'cus_x', value: 50, status: 'PENDING', dueDate: today },
    ];

    const first = await syncAsaas(davi.id);
    expect(first).toEqual({ linked: 1, payments: 2, unlinked: [{ id: 'cus_x', name: 'Cliente só do Asaas' }] });

    const paid = await byExternal('pay_pago');
    expect(paid).toMatchObject({ kind: 'receita', amountCents: 1000_00, accountId: horizonte });
    expect((await liveSettlements(paid.id)).map((x) => [x.amountCents, x.settledOn])).toEqual([[1000_00, today]]);
    const fee = await byExternal('pay_pago:taxa');
    expect(fee).toMatchObject({ kind: 'despesa', amountCents: 9_99 });
    expect(await liveSettlements(fee.id)).toHaveLength(1);

    const [overdue] = await listEntries({ ids: [(await byExternal('pay_atrasado')).id] });
    expect(overdue.status).toBe('vencido');
    expect(await byExternal('pay_outro')).toBeUndefined();

    const forecasts = await db.select().from(s.ledgerEntries).where(and(eq(s.ledgerEntries.origin, 'contrato'), eq(s.ledgerEntries.accountId, horizonte), eq(s.ledgerEntries.accrualMonth, `${monthKey(today)}-01`)));
    expect(forecasts.length).toBeGreaterThan(0);
    for (const f of forecasts) expect(f.cancelReason).toBe('Substituída pela cobrança do Asaas');

    await syncAsaas(davi.id);
    expect(await liveSettlements(paid.id)).toHaveLength(1);
    expect(await db.select().from(s.ledgerEntries).where(eq(s.ledgerEntries.origin, 'asaas'))).toHaveLength(3);
  });

  it('estorno no Asaas estorna a baixa e a taxa; cobrança removida sai do aberto', async () => {
    const davi = await actAs(DAVI);
    customers = [{ id: 'cus_h', name: 'Horizonte Estúdio', cpfCnpj: '12345678000190' }];
    payments = [
      { id: 'pay_1', customer: 'cus_h', value: 500, netValue: 495, status: 'CONFIRMED', dueDate: today, clientPaymentDate: today },
      { id: 'pay_2', customer: 'cus_h', value: 500, status: 'PENDING', dueDate: addDays(today, 30) },
    ];
    await syncAsaas(davi.id);
    payments = [{ ...payments[0], status: 'REFUNDED' }];
    await syncAsaas(davi.id);

    const refunded = await byExternal('pay_1');
    expect(refunded.cancelReason).toBe('Estornada no Asaas');
    expect(await liveSettlements(refunded.id)).toHaveLength(0);
    const fee = await byExternal('pay_1:taxa');
    expect(fee.canceledAt).not.toBeNull();
    expect(await liveSettlements(fee.id)).toHaveLength(0);
    expect((await byExternal('pay_2')).cancelReason).toBe('Removida no Asaas');
  });

  it('cliente sem CNPJ correspondente é ligado à mão e já traz as cobranças', async () => {
    await actAs(DAVI);
    const aurora = await accountIdByName('Aurora Comercial');
    customers = [{ id: 'cus_pf', name: 'Aurora (pessoa física)', cpfCnpj: '11122233344' }];
    payments = [{ id: 'pay_pf', customer: 'cus_pf', value: 200, status: 'PENDING', dueDate: today }];
    const r = await linkAsaasNow('cus_pf', aurora);
    expect(r).toMatchObject({ ok: true, payments: 1, unlinked: [] });
    expect((await byExternal('pay_pf')).accountId).toBe(aurora);
    expect(await linkAsaasNow('cus_pf', await accountIdByName('Horizonte Estúdio'))).toMatchObject({ ok: false });
  });

  it('edição manual de receita do Asaas nos campos sincronizados é recusada; categoria pode', async () => {
    const davi = await actAs(DAVI);
    customers = [{ id: 'cus_h', name: 'Horizonte Estúdio', cpfCnpj: '12345678000190' }];
    payments = [{ id: 'pay_ed', customer: 'cus_h', value: 300, status: 'PENDING', dueDate: today }];
    await syncAsaas(davi.id);
    const e = await byExternal('pay_ed');
    const base = { id: String(e.id), kind: 'receita', title: e.title, dueOn: e.dueOn, accrualMonth: e.accrualMonth.slice(0, 7), categoryId: String(e.categoryId), accountId: String(e.accountId), amount: '300,00', note: 'conferido' };
    const f = (d: Record<string, string>) => { const x = new FormData(); for (const [k, v] of Object.entries(d)) x.set(k, v); return x; };
    expect(await saveEntry(null, f({ ...base, amount: '350,00' }))).toMatchObject({ ok: false });
    expect(await saveEntry(null, f(base))).toMatchObject({ ok: true });
    expect((await byExternal('pay_ed')).note).toBe('conferido');
  });

  it('sem chave configurada, avisa em vez de quebrar', async () => {
    const davi = await actAs(DAVI);
    delete process.env.ASAAS_API_KEY;
    await expect(syncAsaas(davi.id)).rejects.toThrow('ASAAS_API_KEY');
  });
});
