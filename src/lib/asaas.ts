import 'server-only';

import { and, eq, inArray, isNotNull, isNull, notInArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/db';
import { accounts, contracts, finCategories, ledgerEntries, organizations, settlements } from '@/db/schema';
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

/** Uma chamada à API do Asaas. Erro do Asaas vira mensagem legível com o motivo que ele deu. */
async function api(path: string, init: { method?: 'GET' | 'POST'; body?: unknown } = {}): Promise<unknown> {
  const key = process.env.ASAAS_API_KEY;
  if (!key) throw new Error('Configure a chave ASAAS_API_KEY para usar o Asaas.');
  const base = process.env.ASAAS_API_URL ?? 'https://api.asaas.com/v3';
  const res = await fetch(`${base}${path}`, {
    method: init.method ?? 'GET',
    headers: { access_token: key, 'User-Agent': 'EchoOS', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const why = z.object({ errors: z.array(z.object({ description: z.string() })) }).safeParse(json);
    throw new Error(`O Asaas recusou (${res.status})${why.success ? `: ${why.data.errors.map((e) => e.description).join('; ')}` : '.'}`);
  }
  return json;
}

async function listAll<T extends z.ZodTypeAny>(path: string, item: T, query = ''): Promise<z.infer<T>[]> {
  const out: z.infer<T>[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = Page(item).parse(await api(`${path}?limit=100&offset=${offset}${query}`));
    out.push(...page.data);
    if (!page.hasMore) return out;
  }
}

const PAID = new Set(['RECEIVED', 'CONFIRMED', 'RECEIVED_IN_CASH', 'DUNNING_RECEIVED']);
const UNDONE: Record<string, string> = {
  REMOVED: 'Removida no Asaas',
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
  const ctx = await paymentContext();
  const seen: string[] = [];
  let count = 0;
  for (const p of payments) {
    const account = link.get(p.customer);
    if (!account) continue;
    seen.push(...(await applyPayment(p, account, ctx, actorId)));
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

  await replaceForecasts(actorId);

  return { linked, payments: count, unlinked };
}

async function paymentContext() {
  const revenue = await revenueCategory();
  if (!revenue) throw new Error('Crie uma categoria de receita antes de sincronizar.');
  // shortcut: acha a categoria da taxa pelo nome da base inicial; sem ela, a taxa não é lançada.
  const [feeCat] = await db.select({ id: finCategories.id }).from(finCategories).where(and(eq(finCategories.kind, 'despesa'), sql`${finCategories.name} ilike 'taxas de cobran%'`)).limit(1);
  const wallet = (await asaasAccount())?.id ?? null;
  const known = new Set((await db.select({ id: ledgerEntries.externalId }).from(ledgerEntries).where(eq(ledgerEntries.origin, 'asaas'))).map((r) => r.id));
  return { revenueId: revenue.id, feeCatId: feeCat?.id ?? null, wallet, known };
}

/** Uma cobrança do Asaas aplicada no financeiro. Devolve os ids externos que tocou. */
async function applyPayment(p: AsaasPayment, account: { id: number; name: string }, ctx: Awaited<ReturnType<typeof paymentContext>>, actorId: number): Promise<string[]> {
  const r = readPayment(p);
  const base = { accountId: account.id, finAccountId: ctx.wallet, dueOn: r.dueOn, paidOn: r.paidOn, canceled: r.canceled };
  const title = `${p.description?.trim() || 'Cobrança do Asaas'} · ${account.name}`.slice(0, 200);
  await applySpec({ ...base, externalId: p.id, kind: 'receita', title, categoryId: ctx.revenueId, amountCents: r.amountCents }, actorId);
  const feeId = `${p.id}:taxa`;
  // A taxa só existe depois do pagamento; se a cobrança for desfeita, a taxa lançada cai junto.
  if (ctx.feeCatId && r.feeCents > 0 && (r.paidOn || (r.canceled && ctx.known.has(feeId)))) {
    await applySpec({ ...base, externalId: feeId, kind: 'despesa', title: `Taxa do Asaas · ${account.name}`.slice(0, 200), categoryId: ctx.feeCatId, amountCents: r.feeCents }, actorId);
    return [p.id, feeId];
  }
  return [p.id];
}

async function replaceForecasts(actorId: number) {
  // 4. No mês de vencimento em que o Asaas já cobrou o cliente, a cobrança real substitui a prevista pelo contrato.
  // shortcut: vale por cliente e mês; um item cobrado fora do Asaas no mesmo mês precisa ser lançado à mão.
  await db.execute(sql`
    update ledger_entries e set canceled_at = now(), canceled_by_id = ${actorId}, cancel_reason = 'Substituída pela cobrança do Asaas'
    where e.origin = 'contrato' and e.canceled_at is null
      and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)
      and exists (select 1 from ledger_entries a where a.origin = 'asaas' and a.kind = 'receita' and a.canceled_at is null
        and a.account_id = e.account_id and date_trunc('month', a.due_on) = date_trunc('month', e.due_on))`);
}

/** A conta do EchoOS de um cliente do Asaas; liga pelo CNPJ se ainda não estiver ligada. */
async function accountFor(customerId: string): Promise<{ id: number; name: string } | null> {
  const linkedTo = async () =>
    (await db.select({ id: accounts.id, name: organizations.tradeName }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(accounts.asaasCustomerId, customerId)))[0] ?? null;
  const found = await linkedTo();
  if (found) return found;
  const c = Customer.parse(await api(`/customers/${encodeURIComponent(customerId)}`));
  const cnpj = (c.cpfCnpj ?? '').replace(/\D/g, '');
  if (cnpj.length !== 14) return null;
  await db.execute(sql`update accounts a set asaas_customer_id = ${customerId} from organizations o
    where o.id = a.organization_id and o.cnpj = ${cnpj} and a.asaas_customer_id is null
      and not exists (select 1 from accounts x where x.asaas_customer_id = ${customerId})`);
  return linkedTo();
}

/**
 * Webhook do Asaas: o aviso só diz qual cobrança mudou. A cobrança é lida de
 * novo na API, então um aviso falso ou repetido não muda nada.
 */
export async function syncPaymentById(paymentId: string, actorId: number): Promise<'aplicada' | 'sem cliente'> {
  const p = Payment.extend({ deleted: z.boolean().nullish() }).parse(await api(`/payments/${encodeURIComponent(paymentId)}`));
  const account = await accountFor(p.customer);
  if (!account) return 'sem cliente';
  await applyPayment(p.deleted ? { ...p, status: 'REMOVED' } : p, account, await paymentContext(), actorId);
  await replaceForecasts(actorId);
  return 'aplicada';
}

/* =============================================================================
   Escrita: só ao publicar um cliente sugerido
   ========================================================================== */

const Created = z.object({ id: z.string() });

/** Cliente no Asaas: reusa o que já tem o CNPJ, senão cria. */
export async function ensureCustomer(input: { accountId: number; name: string; cnpj: string; email: string | null }): Promise<string> {
  const [mine] = await db.select({ id: accounts.asaasCustomerId }).from(accounts).where(eq(accounts.id, input.accountId));
  if (mine?.id) return mine.id;
  const [existing] = await listAll('/customers', Customer, `&cpfCnpj=${input.cnpj}`);
  const id = existing?.id ?? Created.parse(await api('/customers', { method: 'POST', body: { name: input.name, cpfCnpj: input.cnpj, email: input.email ?? undefined, externalReference: `echoos-conta-${input.accountId}`, notificationDisabled: false } })).id;
  await db.update(accounts).set({ asaasCustomerId: id }).where(eq(accounts.id, input.accountId));
  return id;
}

export type BillingType = 'BOLETO' | 'PIX' | 'CREDIT_CARD' | 'UNDEFINED';

/**
 * Assinatura mensal e, se houver, a cobrança de contratação. O id do contrato
 * vai em externalReference e é procurado antes de criar: repetir nunca duplica.
 */
export async function ensureBilling(input: { contractId: number; customerId: string; billingType: BillingType; monthlyCents: number; firstDueOn: string; endOn: string | null; onceCents: number; description: string }): Promise<void> {
  const ref = `echoos-contrato-${input.contractId}`;
  // Cliente antigo já cobrado à mão no Asaas: adota a assinatura que existe em vez de cobrar duas vezes.
  const active = await listAll('/subscriptions', Created, `&customer=${input.customerId}&status=ACTIVE`);
  const [ours] = await listAll('/subscriptions', Created, `&externalReference=${ref}`);
  if (!ours && active.length > 1) throw new Error(`Este cliente já tem ${active.length} assinaturas ativas no Asaas. Nada foi criado para não cobrar em dobro; ajuste no Asaas e tente de novo.`);
  const adopted = !ours && active.length === 1 ? active[0] : null;
  if (input.monthlyCents > 0 || adopted) {
    const id = ours?.id ?? adopted?.id ?? Created.parse(await api('/subscriptions', { method: 'POST', body: { customer: input.customerId, billingType: input.billingType, value: input.monthlyCents / 100, nextDueDate: input.firstDueOn, cycle: 'MONTHLY', description: input.description, endDate: input.endOn ?? undefined, externalReference: ref } })).id;
    await db.update(contracts).set({ asaasSubscriptionId: id }).where(eq(contracts.id, input.contractId));
  }
  if (input.onceCents > 0 && !adopted) {
    const onceRef = `${ref}-contratacao`;
    const [found] = await listAll('/payments', Created, `&externalReference=${onceRef}`);
    if (!found) await api('/payments', { method: 'POST', body: { customer: input.customerId, billingType: input.billingType, value: input.onceCents / 100, dueDate: input.firstDueOn, description: `${input.description} (contratação)`, externalReference: onceRef } });
  }
}

/** Liga à mão um cliente do Asaas que não bateu pelo CNPJ. */
export async function linkAsaasCustomer(asaasId: string, accountId: number): Promise<boolean> {
  const done = await db.update(accounts).set({ asaasCustomerId: asaasId }).where(and(eq(accounts.id, accountId), isNull(accounts.asaasCustomerId), sql`not exists (select 1 from accounts x where x.asaas_customer_id = ${asaasId})`)).returning({ id: accounts.id });
  return done.length > 0;
}
