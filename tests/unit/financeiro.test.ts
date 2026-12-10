import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';

import { settleEntry } from '@/app/(app)/financeiro/actions';
import { db } from '@/db';
import * as s from '@/db/schema';
import { DAVI, LUIZ, actAs } from '../support/actor';

async function newEntry(cents: number) {
  const [cat] = await db.select().from(s.finCategories).where(eq(s.finCategories.kind, 'receita')).limit(1);
  const davi = await actAs(DAVI);
  const [row] = await db
    .insert(s.ledgerEntries)
    .values({ kind: 'receita', title: 'Serviço fictício de março', categoryId: cat.id, amountCents: cents, accrualMonth: '2026-03-01', dueOn: '2026-03-10', origin: 'manual', createdById: davi.id })
    .returning();
  return row;
}

const form = (data: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(data)) f.set(k, v);
  return f;
};

describe('baixas', () => {
  it('baixa parcial deixa o saldo em aberto e recusa pagar acima do saldo', async () => {
    const entry = await newEntry(3_000_00);
    expect(await settleEntry(null, form({ entryId: String(entry.id), settledOn: '2026-04-05', amount: '1.000,00' }))).toMatchObject({ ok: true });
    const over = await settleEntry(null, form({ entryId: String(entry.id), settledOn: '2026-05-05', amount: '2.500,00' }));
    expect(over.ok).toBe(false);
    expect(await settleEntry(null, form({ entryId: String(entry.id), settledOn: '2026-05-05', amount: '2.000,00' }))).toMatchObject({ ok: true });
    const rows = await db.select().from(s.settlements).where(eq(s.settlements.entryId, entry.id));
    expect(rows.map((r) => r.amountCents).sort()).toEqual([1_000_00, 2_000_00]);
  });

  it('gestor não mexe no financeiro', async () => {
    const entry = await newEntry(1_000_00);
    await actAs(LUIZ);
    const result = await settleEntry(null, form({ entryId: String(entry.id), amount: '100,00' }));
    expect(result.ok).toBe(false);
  });
});

describe('mês de vigência', () => {
  it('conta do aniversário do serviço e vence dentro da vigência', async () => {
    const { billingPeriod } = await import('@/lib/finance');
    expect(billingPeriod('2026-07-15', '2026-07', 10)).toEqual({ start: '2026-07-15', end: '2026-08-14', dueOn: '2026-08-10' });
    expect(billingPeriod('2026-07-15', '2026-08', 20)).toEqual({ start: '2026-08-15', end: '2026-09-14', dueOn: '2026-08-20' });
    expect(billingPeriod('2026-07-15', '2026-09', null).dueOn).toBe('2026-09-15');
    // Começou dia 31: fevereiro vai de 28/02 a 30/03, sem buraco nem sobreposição.
    expect(billingPeriod('2026-01-31', '2026-01', 5)).toEqual({ start: '2026-01-31', end: '2026-02-27', dueOn: '2026-02-05' });
    expect(billingPeriod('2026-01-31', '2026-01', 28).dueOn).toBe('2026-02-27');
    expect(billingPeriod('2026-01-31', '2026-02', 5)).toEqual({ start: '2026-02-28', end: '2026-03-30', dueOn: '2026-03-05' });
  });
});
