import 'server-only';

import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { cache } from 'react';

import { db } from '@/db';
import {
  accounts,
  contractChanges,
  contractItems,
  contracts,
  costCenters,
  finAccounts,
  finCategories,
  finRecurrences,
  ledgerEntries,
  organizations,
  people,
  services,
  settlements,
} from '@/db/schema';
import { addDays, todayISO } from './format';
import { getMe, type Me } from './session';

/* =============================================================================
   Quem vê e datas
   ========================================================================== */

/** Financeiro é da diretoria (MODELO_DE_DADOS §3). Um lugar só para a regra. */
export const canUseFinance = (me: Me) => me.role === 'diretoria';

/** "2026-12" a partir de qualquer data ISO. */
export const monthKey = (iso: string) => iso.slice(0, 7);
export const monthStart = (key: string) => `${key}-01`;

export function addMonths(key: string, n: number): string {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function monthEnd(key: string): string {
  return addDays(monthStart(addMonths(key, 1)), -1);
}

/**
 * Mês de vigência que começa no mês `key`, contado do aniversário do serviço
 * (começou 15/07: 15/07 a 14/08, 15/08 a 14/09). A cobrança vence no primeiro
 * dia de cobrança do contrato dentro desse mês de vigência; sem dia definido,
 * vence no primeiro dia da vigência.
 */
export function billingPeriod(startOn: string, key: string, billingDay: number | null) {
  const day = Number(startOn.slice(8, 10));
  const start = dayIn(key, day);
  const end = addDays(dayIn(addMonths(key, 1), day), -1);
  const due = billingDay ? (billingDay >= Number(start.slice(8, 10)) ? dayIn(key, billingDay) : dayIn(addMonths(key, 1), billingDay)) : start;
  // Vigência curta (começou dia 31, fevereiro vai até 27): o vencimento não passa do fim dela.
  return { start, end, dueOn: due > end ? end : due };
}

/** Dia do mês ajustado ao último dia quando o mês é mais curto (31 em fevereiro vira 28). */
export function dayIn(key: string, day: number): string {
  const last = Number(monthEnd(key).slice(8, 10));
  return `${key}-${String(Math.min(Math.max(day, 1), last)).padStart(2, '0')}`;
}

const MONTH_NAMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export function monthLabel(key: string, short = false): string {
  const [y, m] = key.split('-').map(Number);
  const name = (short ? MONTH_SHORT : MONTH_NAMES)[m - 1];
  return short ? name : `${name[0].toUpperCase()}${name.slice(1)} de ${y}`;
}

/** Mês pedido na URL, ou o atual. Aceita só AAAA-MM. */
export function parseMonth(value: string | string[] | undefined): string {
  const v = Array.isArray(value) ? value[0] : value;
  return v && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : monthKey(todayISO());
}

/* =============================================================================
   Geração de previstos
   ========================================================================== */

/**
 * Valor de um item num mês. O item guarda o valor de hoje; as mudanças de
 * contrato dizem quanto valia antes. Vale a última mudança até o início do mês.
 */
function amountAt(item: { amountCents: number }, changes: Array<{ effectiveOn: string; beforeCents: number | null; afterCents: number | null }>, start: string): number {
  const sorted = [...changes].sort((a, b) => a.effectiveOn.localeCompare(b.effectiveOn));
  const past = sorted.filter((c) => c.effectiveOn <= start && c.afterCents !== null);
  if (past.length) return past.at(-1)!.afterCents!;
  const firstFuture = sorted.find((c) => c.effectiveOn > start && c.beforeCents !== null);
  return firstFuture ? firstFuture.beforeCents! : item.amountCents;
}

/**
 * Cria os lançamentos previstos dos meses pedidos: um por item de contrato
 * mensal ativo e um por recorrência. Idempotente pelos índices únicos de origem
 * e mês, então pode rodar a cada abertura de tela. Meses passados nunca são
 * gerados de forma automática, para não inventar cobrança vencida.
 */
/**
 * Mantém as cobranças previstas em dia com o contrato. Contrato pausado ou
 * encerrado: cancela as previstas ainda sem baixa que vencem a partir da data
 * da pausa ou do encerramento, ou que caem depois do fim da vigência. Contrato
 * retomado: restaura as que foram canceladas por esse motivo e ainda não
 * venceram. Pagas nunca mudam. Pode ser chamada logo depois de mudar o
 * contrato; também roda sozinha a cada abertura do financeiro.
 */
export async function syncContractCharges(actorId: number): Promise<void> {
  const today = todayISO();
  await db.execute(sql`
    update ledger_entries e set canceled_at = now(), canceled_by_id = ${actorId},
      cancel_reason = case when c.status = 'pausado' then 'Contrato pausado' when c.status = 'encerrado' then 'Contrato encerrado' else 'Fora da vigência do contrato' end
    from contracts c, contract_items i
    where e.origin = 'contrato' and e.canceled_at is null and e.contract_item_id = i.id and i.contract_id = c.id
      and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)
      and (
        (c.status in ('pausado', 'encerrado') and e.due_on >= coalesce(
          (select max(x.effective_on) from contract_changes x where x.contract_id = c.id and x.kind in ('pausa', 'encerramento')),
          c.closed_on, ${today}::date))
        or (c.status = 'ativo' and coalesce(e.period_start, e.accrual_month) > coalesce(i.end_on, c.end_on, 'infinity'::date))
      )`);
  await db.execute(sql`
    update ledger_entries e set canceled_at = null, canceled_by_id = null, cancel_reason = null
    from contracts c, contract_items i
    where e.origin = 'contrato' and e.canceled_at is not null and e.contract_item_id = i.id and i.contract_id = c.id
      and e.cancel_reason in ('Contrato pausado', 'Contrato encerrado', 'Fora da vigência do contrato')
      and c.status = 'ativo' and e.due_on >= ${today}::date
      and coalesce(e.period_start, e.accrual_month) <= coalesce(i.end_on, c.end_on, 'infinity'::date)`);
}

/** Categoria das receitas geradas sozinhas: a primeira folha ativa de receita. */
export async function revenueCategory() {
  const [row] = await db
    .select({ id: finCategories.id })
    .from(finCategories)
    .where(and(eq(finCategories.kind, 'receita'), eq(finCategories.active, true), sql`not exists (select 1 from fin_categories k where k.parent_id = ${finCategories.id})`))
    .orderBy(asc(finCategories.position), asc(finCategories.id))
    .limit(1);
  return row;
}

export async function asaasAccount() {
  const [row] = await db.select({ id: finAccounts.id }).from(finAccounts).where(and(eq(finAccounts.kind, 'asaas'), eq(finAccounts.active, true))).limit(1);
  return row;
}

export async function ensureGenerated(keys: string[], createdById: number): Promise<void> {
  const current = monthKey(todayISO());
  await syncContractCharges(createdById);
  const months = keys.filter((k) => k >= current);
  if (!months.length) return;

  const revenueCat = await revenueCategory();
  const asaas = await asaasAccount();

  const items = await db
    .select({
      id: contractItems.id,
      contractId: contracts.id,
      accountId: contracts.accountId,
      billing: contractItems.billing,
      amountCents: contractItems.amountCents,
      startOn: contractItems.startOn,
      endOn: contractItems.endOn,
      phase: contractItems.phase,
      billingDay: contracts.billingDay,
      contractEnd: contracts.endOn,
      service: services.shortName,
      client: organizations.tradeName,
    })
    .from(contractItems)
    .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
    .innerJoin(services, eq(services.id, contractItems.serviceId))
    .innerJoin(accounts, eq(accounts.id, contracts.accountId))
    .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
    .where(and(eq(contracts.status, 'ativo'), inArray(contractItems.billing, ['mensal', 'contratacao'])));
  const changes = items.length
    ? await db.select().from(contractChanges).where(inArray(contractChanges.itemId, items.map((i) => i.id)))
    : [];
  const recurrences = await db.select().from(finRecurrences).where(eq(finRecurrences.active, true));

  const rows: Array<typeof ledgerEntries.$inferInsert> = [];
  for (const key of months) {
    const start = monthStart(key);
    const end = monthEnd(key);
    if (revenueCat) {
      for (const item of items) {
        const itemEnd = item.endOn ?? item.contractEnd;
        const period = billingPeriod(item.startOn, key, item.billingDay);
        if (period.start < item.startOn || (itemEnd && itemEnd < period.start) || item.phase === 'pausado' || item.phase === 'encerrado') continue;
        if (item.billing === 'contratacao' && monthKey(item.startOn) !== key) continue;
        rows.push({
          kind: 'receita',
          title: `${item.service} · ${item.client}`,
          categoryId: revenueCat.id,
          amountCents: amountAt(item, changes.filter((c) => c.itemId === item.id), period.start),
          accrualMonth: start,
          dueOn: period.dueOn,
          periodStart: period.start,
          periodEnd: item.billing === 'contratacao' ? null : period.end,
          finAccountId: asaas?.id ?? null,
          accountId: item.accountId,
          contractId: item.contractId,
          contractItemId: item.id,
          origin: 'contrato',
          createdById,
        });
      }
    }
    for (const r of recurrences) {
      if (r.startOn > end || (r.endOn && r.endOn < start)) continue;
      if (r.frequency === 'anual' && r.startOn.slice(5, 7) !== key.slice(5, 7)) continue;
      rows.push({
        kind: r.kind,
        title: r.title,
        categoryId: r.categoryId,
        costCenterId: r.costCenterId,
        amountCents: r.amountCents,
        accrualMonth: start,
        dueOn: dayIn(key, r.dayOfMonth),
        finAccountId: r.finAccountId,
        supplierId: r.supplierId,
        accountId: r.accountId,
        recurrenceId: r.id,
        origin: 'recorrencia',
        createdById,
      });
    }
  }
  if (rows.length) await db.insert(ledgerEntries).values(rows).onConflictDoNothing();
  // Cobranças geradas antes da regra de vigência: ainda abertas, ganham a vigência e o vencimento novos.
  for (const r of rows.filter((x) => x.origin === 'contrato' && x.periodStart)) {
    await db.execute(sql`
      update ledger_entries e set due_on = ${r.dueOn}::date, period_start = ${r.periodStart}::date, period_end = ${r.periodEnd ?? null}::date
      where e.origin = 'contrato' and e.contract_item_id = ${r.contractItemId!} and e.accrual_month = ${r.accrualMonth}::date
        and e.period_start is null and e.canceled_at is null and e.external_id is null
        and not exists (select 1 from settlements s where s.entry_id = e.id and s.reversed_at is null)`);
  }
}

/**
 * Porta de entrada de toda tela do financeiro: confere a permissão e garante os
 * previstos do mês atual e do próximo. Roda uma vez por requisição, mesmo
 * chamada pelo layout e pela página, que o Next renderiza em paralelo.
 */
export const prepareFinance = cache(async (): Promise<Me> => {
  const me = await getMe();
  if (!canUseFinance(me)) notFound();
  const current = monthKey(todayISO());
  await ensureGenerated([current, addMonths(current, 1)], me.id);
  return me;
});

/* =============================================================================
   Leitura
   ========================================================================== */

export type EntryStatus = 'previsto' | 'vencido' | 'parcial' | 'pago' | 'cancelado';

export const STATUS_LABEL: Record<EntryStatus, string> = {
  previsto: 'Previsto',
  vencido: 'Vencido',
  parcial: 'Parcial',
  pago: 'Pago',
  cancelado: 'Cancelado',
};

export type EntryRow = {
  id: number;
  kind: 'receita' | 'despesa';
  title: string;
  amountCents: number;
  paidCents: number;
  openCents: number;
  accrualMonth: string;
  periodStart: string | null;
  periodEnd: string | null;
  dueOn: string;
  lastPaidOn: string | null;
  status: EntryStatus;
  origin: string;
  note: string | null;
  categoryId: number;
  category: string;
  nature: 'fixa' | 'variavel' | null;
  isTax: boolean;
  costCenterId: number | null;
  costCenter: string | null;
  finAccountId: number | null;
  finAccount: string | null;
  accountId: number | null;
  client: string | null;
  supplierId: number | null;
  supplier: string | null;
  contractItemId: number | null;
  recurrenceId: number | null;
  canceledAt: Date | null;
  cancelReason: string | null;
};

export type EntryFilter = {
  from?: string;
  to?: string;
  /** Qual data o período usa: vencimento (padrão) ou competência. */
  by?: 'vencimento' | 'competencia';
  kind?: 'receita' | 'despesa';
  categoryId?: number;
  finAccountId?: number;
  accountId?: number;
  ids?: number[];
};

function statusOf(e: { amountCents: number; paidCents: number; dueOn: string; canceledAt: Date | null }, today: string): EntryStatus {
  if (e.canceledAt) return 'cancelado';
  if (e.paidCents >= e.amountCents) return 'pago';
  if (e.dueOn < today) return 'vencido';
  if (e.paidCents > 0) return 'parcial';
  return 'previsto';
}

const clientOrg = sql<string | null>`(select o.trade_name from accounts a join organizations o on o.id = a.organization_id where a.id = ${ledgerEntries.accountId})`;
const supplierOrg = sql<string | null>`(select o.trade_name from organizations o where o.id = ${ledgerEntries.supplierId})`;

export async function listEntries(f: EntryFilter = {}): Promise<EntryRow[]> {
  const dateCol = f.by === 'competencia' ? ledgerEntries.accrualMonth : ledgerEntries.dueOn;
  const rows = await db
    .select({
      id: ledgerEntries.id,
      kind: ledgerEntries.kind,
      title: ledgerEntries.title,
      amountCents: ledgerEntries.amountCents,
      accrualMonth: ledgerEntries.accrualMonth,
      periodStart: ledgerEntries.periodStart,
      periodEnd: ledgerEntries.periodEnd,
      dueOn: ledgerEntries.dueOn,
      origin: ledgerEntries.origin,
      note: ledgerEntries.note,
      categoryId: ledgerEntries.categoryId,
      category: finCategories.name,
      nature: finCategories.nature,
      isTax: finCategories.isTax,
      costCenterId: ledgerEntries.costCenterId,
      costCenter: costCenters.name,
      finAccountId: ledgerEntries.finAccountId,
      finAccount: finAccounts.name,
      accountId: ledgerEntries.accountId,
      client: clientOrg,
      supplierId: ledgerEntries.supplierId,
      supplier: supplierOrg,
      contractItemId: ledgerEntries.contractItemId,
      recurrenceId: ledgerEntries.recurrenceId,
      canceledAt: ledgerEntries.canceledAt,
      cancelReason: ledgerEntries.cancelReason,
      paidCents: sql<number>`coalesce((select sum(s.amount_cents) from settlements s where s.entry_id = ${ledgerEntries.id} and s.reversed_at is null), 0)::bigint`.mapWith(Number),
      lastPaidOn: sql<string | null>`(select max(s.settled_on)::text from settlements s where s.entry_id = ${ledgerEntries.id} and s.reversed_at is null)`,
    })
    .from(ledgerEntries)
    .innerJoin(finCategories, eq(finCategories.id, ledgerEntries.categoryId))
    .leftJoin(costCenters, eq(costCenters.id, ledgerEntries.costCenterId))
    .leftJoin(finAccounts, eq(finAccounts.id, ledgerEntries.finAccountId))
    .where(
      and(
        f.from ? gte(dateCol, f.from) : undefined,
        f.to ? lte(dateCol, f.to) : undefined,
        f.kind ? eq(ledgerEntries.kind, f.kind) : undefined,
        f.categoryId ? eq(ledgerEntries.categoryId, f.categoryId) : undefined,
        f.finAccountId ? eq(ledgerEntries.finAccountId, f.finAccountId) : undefined,
        f.accountId ? eq(ledgerEntries.accountId, f.accountId) : undefined,
        f.ids ? (f.ids.length ? inArray(ledgerEntries.id, f.ids) : sql`false`) : undefined,
      ),
    )
    .orderBy(asc(ledgerEntries.dueOn), asc(ledgerEntries.id));
  const today = todayISO();
  return rows.map((r) => {
    const paidCents = Number(r.paidCents);
    const status = statusOf({ ...r, paidCents }, today);
    return { ...r, paidCents, openCents: status === 'cancelado' ? 0 : Math.max(0, r.amountCents - paidCents), status };
  });
}

/** Baixas válidas num intervalo, com o tipo do lançamento: a base do regime de caixa. */
export async function cashMovements(from: string, to: string) {
  return db
    .select({
      settledOn: settlements.settledOn,
      amountCents: settlements.amountCents,
      kind: ledgerEntries.kind,
      finAccountId: settlements.finAccountId,
      categoryId: ledgerEntries.categoryId,
    })
    .from(settlements)
    .innerJoin(ledgerEntries, eq(ledgerEntries.id, settlements.entryId))
    .where(and(isNull(settlements.reversedAt), gte(settlements.settledOn, from), lte(settlements.settledOn, to)));
}

export async function listTransfers(limit = 20) {
  return db.execute<{ id: number; amount_cents: number; on: string; note: string | null; from_name: string; to_name: string }>(sql`
    select t.id, t.amount_cents::int, t.on::text, t.note, f.name as from_name, d.name as to_name
    from fin_transfers t join fin_accounts f on f.id = t.from_id join fin_accounts d on d.id = t.to_id
    where t.reversed_at is null order by t.on desc, t.id desc limit ${limit}`);
}

export type FinAccountBalance = { id: number; name: string; kind: string; balanceCents: number; active: boolean };

export async function accountBalances(): Promise<FinAccountBalance[]> {
  const rows = await db
    .select({
      id: finAccounts.id,
      name: finAccounts.name,
      kind: finAccounts.kind,
      active: finAccounts.active,
      opening: finAccounts.openingCents,
      moved: sql<number>`coalesce((
        select sum(case when e.kind = 'receita' then s.amount_cents else -s.amount_cents end)
        from settlements s join ledger_entries e on e.id = s.entry_id
        where s.fin_account_id = fin_accounts.id and s.reversed_at is null and s.settled_on >= fin_accounts.opening_on
      ), 0)::bigint`.mapWith(Number),
      moved2: sql<number>`coalesce((
        select sum(case when t.to_id = fin_accounts.id then t.amount_cents else -t.amount_cents end)
        from fin_transfers t
        where (t.to_id = fin_accounts.id or t.from_id = fin_accounts.id) and t.reversed_at is null and t.on >= fin_accounts.opening_on
      ), 0)::bigint`.mapWith(Number),
    })
    .from(finAccounts)
    .orderBy(asc(finAccounts.position), asc(finAccounts.id));
  return rows.map((r) => ({ id: r.id, name: r.name, kind: r.kind, active: r.active, balanceCents: r.opening + Number(r.moved) + Number(r.moved2) }));
}

/**
 * MRR num mês: soma dos itens mensais de contratos ativos vigentes no primeiro
 * dia do mês, com o valor da época. Contrato pausado não entra.
 */
export async function mrrAt(key: string): Promise<number> {
  const start = monthStart(key);
  const items = await db
    .select({ id: contractItems.id, amountCents: contractItems.amountCents, startOn: contractItems.startOn, endOn: contractItems.endOn, contractEnd: contracts.endOn, closedOn: contracts.closedOn, status: contracts.status, phase: contractItems.phase })
    .from(contractItems)
    .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
    .where(and(eq(contractItems.billing, 'mensal'), inArray(contracts.status, ['ativo', 'encerrado'])));
  const live = items.filter((i) => {
    const end = i.endOn ?? i.closedOn ?? i.contractEnd;
    if (i.status === 'ativo' && (i.phase === 'pausado' || i.phase === 'encerrado')) return false;
    return i.startOn <= monthEnd(key) && (!end || end >= start);
  });
  if (!live.length) return 0;
  const changes = await db.select().from(contractChanges).where(inArray(contractChanges.itemId, live.map((i) => i.id)));
  return live.reduce((sum, i) => sum + amountAt(i, changes.filter((c) => c.itemId === i.id), key), 0);
}

/* =============================================================================
   Opções dos formulários
   ========================================================================== */

export type Option = { id: number; label: string };
export type CategoryOption = Option & { kind: 'receita' | 'despesa'; parentId: number | null; nature: 'fixa' | 'variavel' | null; isTax: boolean; active: boolean; position: number };

export async function formOptions() {
  const [categories, finAccountRows, centers, clients, suppliers] = await Promise.all([
    db.select().from(finCategories).orderBy(asc(finCategories.kind), asc(finCategories.position), asc(finCategories.name)),
    db.select().from(finAccounts).orderBy(asc(finAccounts.position), asc(finAccounts.id)),
    db.select().from(costCenters).orderBy(asc(costCenters.name)),
    db
      .select({ id: accounts.id, label: organizations.tradeName })
      .from(accounts)
      .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
      .where(isNull(accounts.archivedAt))
      .orderBy(asc(organizations.tradeName)),
    // Fornecedor é uma organização que já recebeu um lançamento ou recorrência, mais as que não são cliente nem lead.
    db
      .select({ id: organizations.id, label: organizations.tradeName })
      .from(organizations)
      .where(
        sql`${organizations.id} in (select supplier_id from ledger_entries where supplier_id is not null union select supplier_id from fin_recurrences where supplier_id is not null)
            or (${organizations.cnpj} is null and ${organizations.id} not in (select organization_id from accounts))`,
      )
      .orderBy(asc(organizations.tradeName)),
  ]);
  return {
    categories: categories.map((c) => ({ id: c.id, label: c.name, kind: c.kind, parentId: c.parentId, nature: c.nature, isTax: c.isTax, active: c.active, position: c.position })) as CategoryOption[],
    finAccounts: finAccountRows.map((a) => ({ id: a.id, label: a.name, kind: a.kind, active: a.active, openingCents: a.openingCents, openingOn: a.openingOn, closingDay: a.closingDay, dueDay: a.dueDay })),
    costCenters: centers.map((c) => ({ id: c.id, label: c.name, kind: c.kind, active: c.active })),
    clients,
    suppliers,
  };
}

export type FormOptions = Awaited<ReturnType<typeof formOptions>>;

/** Nome de categoria com o pai na frente: "Despesas fixas › Ferramentas". */
export function categoryPath(cats: CategoryOption[], id: number): string {
  const c = cats.find((x) => x.id === id);
  if (!c) return '';
  const parent = c.parentId ? cats.find((x) => x.id === c.parentId) : null;
  return parent ? `${parent.label} › ${c.label}` : c.label;
}

export async function recurrenceList() {
  return db
    .select({
      id: finRecurrences.id,
      kind: finRecurrences.kind,
      title: finRecurrences.title,
      amountCents: finRecurrences.amountCents,
      frequency: finRecurrences.frequency,
      dayOfMonth: finRecurrences.dayOfMonth,
      startOn: finRecurrences.startOn,
      endOn: finRecurrences.endOn,
      active: finRecurrences.active,
      categoryId: finRecurrences.categoryId,
      category: finCategories.name,
      nature: finCategories.nature,
      costCenterId: finRecurrences.costCenterId,
      finAccountId: finRecurrences.finAccountId,
      finAccount: finAccounts.name,
      supplierId: finRecurrences.supplierId,
      supplier: sql<string | null>`(select o.trade_name from organizations o where o.id = ${finRecurrences.supplierId})`,
      accountId: finRecurrences.accountId,
      createdBy: people.name,
    })
    .from(finRecurrences)
    .innerJoin(finCategories, eq(finCategories.id, finRecurrences.categoryId))
    .leftJoin(finAccounts, eq(finAccounts.id, finRecurrences.finAccountId))
    .innerJoin(people, eq(people.id, finRecurrences.createdById))
    .orderBy(asc(finRecurrences.kind), asc(finRecurrences.title));
}

export type RecurrenceRow = Awaited<ReturnType<typeof recurrenceList>>[number];

/** Valor mensal equivalente: anual dividido por 12. */
export const monthlyEquivalent = (r: { amountCents: number; frequency: 'mensal' | 'anual' }) => (r.frequency === 'anual' ? Math.round(r.amountCents / 12) : r.amountCents);
