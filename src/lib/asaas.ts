import 'server-only';

import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/db';
import { accounts, finCategories, ledgerEntries, organizations, settlements } from '@/db/schema';
import { asaasAccount, monthKey, monthStart, revenueCategory } from './finance';
import { todayISO } from './format';

/*
 * Leitura do Asaas: clientes ligados pelo CNPJ e cobranças viram lançamentos
 * de receita com a baixa real. O EchoOS só lê; nada é criado no Asaas.
 */

const Page = <T extends z.ZodTypeAny>(item: T) => z.object({ hasMore: z.boolean(), data: z.array(item) });

const Customer = z.object({ id: z.string(), name: z.string(), cpfCnpj: z.string().nullish() });

const Payment = z.object({
  id: z.string(),
  customer: z.string(),
  value: z.number(),
  netValue: z.number().nullish(),
  status: z.string(),
  dueDate: z.string(),
  paymentDate: z.string().nullish(),
  clientPaymentDate: z.string().nullish(),
  description: z.string().nullish(),
});
export type AsaasPayment = z.infer<typeof Payment>;

async function listAll<T extends z.ZodTypeAny>(path: string, item: T): Promise<z.infer<T>[]> {
  const key = process.env.ASAAS_API_KEY;
  if (!key) throw new Error('Configure a chave ASAAS_API_KEY para sincronizar com o Asaas.');
  const base = process.env.ASAAS_API_URL ?? 'https://api.asaas.com/v3';
  const out: z.infer<T>[] = [];
  for (let offset = 0; ; offset += 100) {
    const res = await fetch(`${base}${path}?limit=100&offset=${offset}`, { headers: { access_token: key, 'User-Agent': 'EchoOS' }, cache: 'no-store' });
    if (!res.ok) throw new Error(`O Asaas respondeu ${res.status} ao listar ${path}.`);
    const page = Page(item).parse(await res.json());
    out.push(...page.data);
    if (!page.hasMore) return out;
  }
}

const PAID = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED']);
const UNDONE: Record<string, string> = {
  REFUNDED: 'Estornada no Asaas',
  REFUND_REQUESTED: 'Estornada no Asaas',
  REFUND_IN_PROGRESS: 'Estornada no Asaas',
  CHARGEBACK_REQUESTED: 'Contestada no Asaas',
  CHARGEBACK_DISPUTE: 'Contestada no Asaas',
  AWAITING_CHARGEBACK_REVERSAL: 'Contestada no Asaas',
};
const REMOVED = 'Removida no Asaas';
const ASAAS_REASONS = [...new Set([...Object.values(UNDONE), REMOVED])];

/** O que uma cobrança do Asaas significa aqui: aberta, paga em tal dia, ou desfeita. */
export function readPayment(p: AsaasPayment) {
  const cents = Math.round(p.value * 100);
  const paid = PAID.has(p.status);
  return {
    amountCents: cents,
    dueOn: p.dueDate,
    paidOn: paid ? (p.paymentDate ?? p.clientPaymentDate ?? todayISO()) : null,
    canceled: UNDONE[p.status] ?? null,
    feeCents: p.netValue != null ? Math.max(0, cents - Math.round(p.netValue * 100)) : 0,
  };
}

type Spec = {
  externalId: string;
  kind: 'receita' | 'despesa';
  title: string;
  categoryId: number;
  amountCents: number;
  dueOn: string;
  accountId: number;
  finAccountId: number | null;
  paidOn: string | null;
  canceled: string | null;
};

/** Deixa o lançamento igual ao Asaas. Rodar de novo não muda nada. */
async function applySpec(s: Spec, actorId: number) {
  await db.transaction(async (tx) => {
    const accrualMonth = monthStart(monthKey(s.dueOn));
    // O upsert trava a linha: duas sincronizações ao mesmo tempo não baixam duas vezes.
    const [entry] = await tx
      .insert(ledgerEntries)
      .values({ kind: s.kind, title: s.title, categoryId: s.categoryId, amountCents: s.amountCents, accrualMonth, dueOn: s.dueOn, finAccountId: s.finAccountId, accountId: s.accountId, origin: 'asaas', externalId: s.externalId, createdById: actorId })
      .onConflictDoUpdate({ target: ledgerEntries.externalId, targetWhere: sql`${ledgerEntries.origin} = 'asaas'`, set: { title: s.title, amountCents: s.amountCents, accrualMonth, dueOn: s.dueOn } })
      .returning({ id: ledgerEntries.id, canceledAt: ledgerEntries.canceledAt, cancelReason: ledgerEntries.cancelReason });
    const live = and(eq(settlements.entryId, entry.id), isNull(settlements.reversedAt));
    if (s.canceled) {
      await tx.update(settlements).set({ reversedAt: new Date() }).where(live);
      if (!entry.canceledAt) await tx.update(ledgerEntries).set({ canceledAt: new Date(), cancelReason: s.canceled, canceledById: actorId }).where(eq(ledgerEntries.id, entry.id));
      return;
    }
    if (entry.canceledAt && ASAAS_REASONS.includes(entry.cancelReason ?? '')) {
      await tx.update(ledgerEntries).set({ canceledAt: null, cancelReason: null, canceledById: null }).where(eq(ledgerEntries.id, entry.id));
    }
    // Pendente com baixa feita à mão fica como está: só o Asaas desfazendo a cobrança estorna.
    if (s.paidOn && !(await tx.select({ id: settlements.id }).from(settlements).where(live)).length) {
      await tx.insert(settlements).values({ entryId: entry.id, amountCents: s.amountCents, settledOn: s.paidOn, finAccountId: s.finAccountId, createdById: actorId });
    }
  });
}

export type AsaasSyncResult = { linked: number; payments: number; unlinked: Array<{ id: string; name: string }> };

export async function syncAsaas(actorId: number): Promise<AsaasSyncResult> {
  const [customers, payments] = await Promise.all([listAll('/customers', Customer), listAll('/payments', Payment)]);

  // 1. Liga cliente do Asaas à conta com o mesmo CNPJ.
  const byCnpj = new Map(customers.flatMap((c) => { const d = (c.cpfCnpj ?? '').replace(/\D/g, ''); return d.length === 14 ? [[d, c.id] as const] : []; }));
  const free = await db
    .select({ id: accounts.id, cnpj: organizations.cnpj })
    .from(accounts)
    .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
    .where(and(isNull(accounts.asaasCustomerId), isNotNull(organizations.cnpj)));
  let linked = 0;
  for (const a of free) {
    const asaasId = byCnpj.get(a.cnpj!);
    if (!asaasId) continue;
    // Outro cliente do EchoOS já com este id do Asaas: deixa para ligar à mão.
    const done = await db.update(accounts).set({ asaasCustomerId: asaasId }).where(and(eq(accounts.id, a.id), sql`not exists (select 1 from accounts x where x.asaas_customer_id = ${asaasId})`)).returning({ id: accounts.id });
    linked += done.length;
  }

  const link = new Map(
    (await db
      .select({ asaasId: accounts.asaasCustomerId, id: accounts.id, name: organizations.tradeName })
      .from(accounts)
      .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
      .where(isNotNull(accounts.asaasCustomerId))).map((r) => [r.asaasId!, r]),
  );
  const withPayments = new Set(payments.map((p) => p.customer));
  const unlinked = customers.filter((c) => withPayments.has(c.id) && !link.has(c.id)).map((c) => ({ id: c.id, name: c.name }));

  // 2. Cada cobrança de cliente ligado vira receita; a taxa do Asaas vira despesa.
  const revenue = await revenueCategory();
  if (!revenue) throw new Error('Crie uma categoria de receita antes de sincronizar.');
  // shortcut: acha a categoria da taxa pelo nome da base inicial; sem ela, a taxa não é lançada.
  const [feeCat] = await db.select({ id: finCategories.id }).from(finCategories).where(and(eq(finCategories.kind, 'despesa'), sql`${finCategories.name} ilike 'taxas de cobran%'`)).limit(1);
  const wallet = (await asaasAccount())?.id ?? null;
  const known = new Set((await db.select({ id: ledgerEntries.externalId }).from(ledgerEntries).where(eq(ledgerEntries.origin, 'asaas'))).map((r) => r.id));
  const seen: string[] = [];
  let count = 0;
  for (const p of payments) {
    const account = link.get(p.customer);
    if (!account) continue;
    const r = readPayment(p);
    const base = { accountId: account.id, finAccountId: wallet, dueOn: r.dueOn, paidOn: r.paidOn, canceled: r.canceled };
    const title = `${p.description?.trim() || 'Cobrança do Asaas'} · ${account.name}`.slice(0, 200);
    await applySpec({ ...base, externalId: p.id, kind: 'receita', title, categoryId: revenue.id, amountCents: r.amountCents }, actorId);
    seen.push(p.id);
    const feeId = `${p.id}:taxa`;
    // A taxa só existe depois do pagamento; se a cobrança for desfeita, a taxa lançada cai junto.
    if (feeCat && r.feeCents > 0 && (r.paidOn || (r.canceled && known.has(feeId)))) {
      await applySpec({ ...base, externalId: feeId, kind: 'despesa', title: `Taxa do Asaas · ${account.name}`.slice(0, 200), categoryId: feeCat.id, amountCents: r.feeCents }, actorId);
      seen.push(feeId);
    }
    count++;
  }

  // 3. Cobrança que sumiu do Asaas (removida) deixa de contar como em aberto.
  if (link.size) {
    await db
      .update(ledgerEntries)
      .set({ canceledAt: new Date(), cancelReason: REMOVED, canceledById: actorId })
      .where(and(
        eq(ledgerEntries.origin, 'asaas'),
        isNull(ledgerEntries.canceledAt),
        seen.length ? notInArray(ledgerEntries.externalId, seen) : undefined,
        inArray(ledgerEntries.accountId, [...link.values()].map((a) => a.id)),
        sql`not exists (select 1 from settlements s where s.entry_id = ${ledgerEntries.id} and s.reversed_at is null)`,
      ));
  }

  // 4. No mês de vencimento em que o Asaas já cobrou o cliente, a cobrança real substitui a prevista pelo contrato.
  // shortcut: vale por cliente e mês; um item cobrado fora do Asaas no mesmo mês precisa ser lançado à mão.
  await db.execute(sql`
    update ledger_entries e set canceled_at = now(), canceled_by_id = ${actorId}, cancel_reason = 'Substituída pela cobrança do Asaas'
    where e.origin = 'contrato' and e.canceled_at is null
      and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)
      and exists (select 1 from ledger_entries a where a.origin = 'asaas' and a.kind = 'receita' and a.canceled_at is null
        and a.account_id = e.account_id and date_trunc('month', a.due_on) = date_trunc('month', e.due_on))`);

  return { linked, payments: count, unlinked };
}

/** Liga à mão um cliente do Asaas que não bateu pelo CNPJ. */
export async function linkAsaasCustomer(asaasId: string, accountId: number): Promise<boolean> {
  const done = await db.update(accounts).set({ asaasCustomerId: asaasId }).where(and(eq(accounts.id, accountId), isNull(accounts.asaasCustomerId), sql`not exists (select 1 from accounts x where x.asaas_customer_id = ${asaasId})`)).returning({ id: accounts.id });
  return done.length > 0;
}
