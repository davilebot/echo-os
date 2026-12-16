import 'server-only';

import { and, eq, gte, inArray, isNotNull, lt, sql } from 'drizzle-orm';

import { db } from '@/db';
import { contractItems, contracts, deliveredItems, deliveries, people, projects, statuses, tasks } from '@/db/schema';
import { listAccounts, type AccountSummary } from './accounts';
import { addDays, todayISO } from './format';
import type { Me } from './session';

/**
 * Receita em risco: a mensalidade de quem está em risco hoje, mais (por mês) o
 * que vence sem renovação automática. Em atenção entra separado, como alerta.
 */
export function revenueAtRisk(accounts: AccountSummary[]) {
  const mrr = accounts.reduce((sum, a) => sum + a.mrrCents, 0);
  const risk = accounts.filter((a) => a.health === 'risco').sort((a, b) => b.mrrCents - a.mrrCents);
  const watch = accounts.filter((a) => a.health === 'atencao').sort((a, b) => b.mrrCents - a.mrrCents);
  const riskCents = risk.reduce((sum, a) => sum + a.mrrCents, 0);
  const watchCents = watch.reduce((sum, a) => sum + a.mrrCents, 0);
  return { mrr, risk, watch, riskCents, watchCents, share: mrr ? riskCents / mrr : 0 };
}

const monthStart = (iso: string, plus = 0) => {
  const d = new Date(`${iso.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + plus);
  return d.toISOString().slice(0, 10);
};

/** Tudo o que o painel de métricas cruza. Dinheiro só aparece para quem pode ver. */
export async function metricsBoard(me: Me) {
  const today = todayISO();
  const accounts = await listAccounts(me);
  const ids = accounts.map((a) => a.id);
  const risk = revenueAtRisk(accounts);
  const since30 = addDays(today, -30);

  // Vencimentos: os próximos 3 meses, mês a mês, separando quem renova sozinho.
  const months = [0, 1, 2].map((i) => ({ start: monthStart(today, i), end: monthStart(today, i + 1) }));
  const ending = ids.length
    ? await db
        .select({ accountId: contracts.accountId, endOn: contracts.endOn, autoRenew: contracts.autoRenew, cents: sql<number>`coalesce(sum(${contractItems.amountCents}) filter (where ${contractItems.billing} = 'mensal'), 0)::int` })
        .from(contracts)
        .innerJoin(contractItems, eq(contractItems.contractId, contracts.id))
        .where(and(inArray(contracts.accountId, ids), eq(contracts.status, 'ativo'), isNotNull(contracts.endOn), gte(contracts.endOn, months[0].start), lt(contracts.endOn, months[2].end)))
        .groupBy(contracts.accountId, contracts.endOn, contracts.autoRenew)
    : [];
  const byMonth = months.map((m) => {
    const rows = ending.filter((e) => e.endOn! >= m.start && e.endOn! < m.end);
    return {
      month: m.start,
      exposed: rows.filter((r) => !r.autoRenew).reduce((s, r) => s + r.cents, 0),
      renewing: rows.filter((r) => r.autoRenew).reduce((s, r) => s + r.cents, 0),
      accounts: rows.map((r) => ({ id: r.accountId, name: accounts.find((a) => a.id === r.accountId)?.name ?? '', endOn: r.endOn!, autoRenew: r.autoRenew, cents: r.cents })),
    };
  });

  // Operação: carga por pessoa e o ritmo dos últimos 30 dias.
  const scope = ids.length ? inArray(projects.accountId, ids) : sql`false`;
  const [load, delivered] = await Promise.all([
    db
      .select({
        id: people.id,
        name: people.name,
        open: sql<number>`count(*) filter (where ${statuses.category} not in ('concluido','cancelado'))::int`,
        late: sql<number>`count(*) filter (where ${statuses.category} not in ('concluido','cancelado') and ${tasks.dueOn} < ${today} and not exists (select 1 from task_blocks b where b.task_id = ${tasks.id} and b.resolved_at is null))::int`,
        done30: sql<number>`count(*) filter (where ${tasks.completedAt} >= ${since30}::date)::int`,
        onTime30: sql<number>`count(*) filter (where ${tasks.completedAt} >= ${since30}::date and (${tasks.dueOn} is null or ${tasks.completedAt}::date <= ${tasks.dueOn}))::int`,
      })
      .from(tasks)
      .innerJoin(statuses, eq(statuses.id, tasks.statusId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .innerJoin(people, eq(people.id, tasks.assigneeId))
      .where(me.role === 'diretoria' ? undefined : scope)
      .groupBy(people.id, people.name)
      .orderBy(people.name),
    ids.length
      ? db
          .select({
            n: sql<number>`count(distinct ${deliveries.id})::int`,
            items: sql<number>`count(${deliveredItems.id})::int`,
            rejected: sql<number>`count(${deliveredItems.id}) filter (where ${deliveredItems.status} = 'rejeitado')::int`,
          })
          .from(deliveries)
          .innerJoin(contractItems, eq(contractItems.id, deliveries.contractItemId))
          .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
          .leftJoin(deliveredItems, eq(deliveredItems.deliveryId, deliveries.id))
          .where(and(inArray(contracts.accountId, ids), gte(deliveries.deliveredOn, since30)))
      : [{ n: 0, items: 0, rejected: 0 }],
  ]);

  return {
    accounts,
    risk,
    byMonth,
    load: load.filter((p) => p.open || p.done30),
    delivered: delivered[0],
    health: { boa: accounts.filter((a) => a.health === 'boa').length, atencao: risk.watch.length, risco: risk.risk.length },
    onboarding: accounts.filter((a) => a.services.some((s) => s.phase === 'onboarding')).length,
    late: accounts.reduce((s, a) => s + a.lateTasks, 0),
  };
}
