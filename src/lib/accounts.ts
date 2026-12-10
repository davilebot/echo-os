import 'server-only';

import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { db } from '@/db';
import {
  accounts,
  contractItems,
  contracts,
  healthSignals,
  organizations,
  people,
  projects,
  services,
  statuses,
  taskBlocks,
  tasks,
  taxonomyValues,
  interactions,
} from '@/db/schema';
import { visibleAccountIds } from './access';
import { addDays, daysBetween, plural, todayISO } from './format';
import type { Me } from './session';

export type AccountStatus = 'onboarding' | 'ongoing' | 'em_risco' | 'inativo';
export type Health = 'boa' | 'atencao' | 'risco';

export const STATUS_LABEL: Record<AccountStatus, string> = { onboarding: 'Onboarding', ongoing: 'Ongoing', em_risco: 'Em risco', inativo: 'Inativo' };
export const HEALTH_LABEL: Record<Health, string> = { boa: 'Boa', atencao: 'Atenção', risco: 'Em risco' };

export type HealthCause = { kind: 'atraso' | 'bloqueio' | 'contrato' | 'sinal' | 'cobranca' | 'contato'; label: string; href?: string };

export type AccountSummary = {
  id: number;
  name: string;
  legalName: string | null;
  cnpj: string | null;
  segment: string | null;
  city: string | null;
  uf: string | null;
  ownerId: number;
  owner: string;
  mrrCents: number;
  status: AccountStatus;
  health: Health;
  causes: HealthCause[];
  services: Array<{ name: string; phase: string }>;
  openTasks: number;
  lateTasks: number;
  lastContactDays: number | null;
  nextContractEnd: string | null;
};

/**
 * Situação e saúde calculadas, uma regra só (MODELO_DE_DADOS §4):
 * risco = sinal de risco aberto ou último mês de vigência sem renovação automática;
 * atenção = tarefa do cliente atrasada, bloqueio aberto ou sinal de atenção.
 */
/** Não contam como atraso do cliente: lembretes do gestor (acompanhamento interno) e tarefas bloqueadas (esperam alguém). */
const GESTOR = sql`(exists (select 1 from template_steps ts join project_templates r on r.id = ts.template_id where ts.id = ${tasks.templateStepId} and r.audience = 'gestor')
  or exists (select 1 from task_blocks b where b.task_id = ${tasks.id} and b.resolved_at is null))`;

export async function listAccounts(me: Me, only?: number[]): Promise<AccountSummary[]> {
  const ids = await visibleAccountIds(me);
  const scope = ids === 'all' ? only : (only ?? ids).filter((id) => ids.includes(id));
  if (scope && scope.length === 0) return [];

  const today = todayISO();
  const rows = await db
    .select({
      id: accounts.id,
      name: organizations.tradeName,
      legalName: organizations.legalName,
      cnpj: organizations.cnpj,
      segment: taxonomyValues.label,
      city: organizations.city,
      uf: organizations.uf,
      ownerId: accounts.ownerId,
      owner: people.name,
    })
    .from(accounts)
    .innerJoin(organizations, eq(organizations.id, accounts.organizationId))
    .innerJoin(people, eq(people.id, accounts.ownerId))
    .leftJoin(taxonomyValues, eq(taxonomyValues.id, organizations.segmentId))
    .where(and(isNull(accounts.archivedAt), scope ? inArray(accounts.id, scope) : undefined))
    .orderBy(asc(organizations.tradeName));
  if (!rows.length) return [];
  const accountIds = rows.map((row) => row.id);

  const [items, taskStats, blocks, signals, lastContacts, overdue] = await Promise.all([
    db
      .select({ accountId: contracts.accountId, contractStatus: contracts.status, endOn: contracts.endOn, autoRenew: contracts.autoRenew, billing: contractItems.billing, amount: contractItems.amountCents, phase: contractItems.phase, service: services.shortName, itemEnd: contractItems.endOn })
      .from(contractItems)
      .innerJoin(contracts, eq(contracts.id, contractItems.contractId))
      .innerJoin(services, eq(services.id, contractItems.serviceId))
      .where(inArray(contracts.accountId, accountIds)),
    db
      .select({
        accountId: projects.accountId,
        open: sql<number>`count(*) filter (where ${statuses.category} not in ('concluido','cancelado'))::int`,
        late: sql<number>`count(*) filter (where ${statuses.category} not in ('concluido','cancelado') and ${tasks.dueOn} < ${today} and not ${GESTOR})::int`,
        lateTitle: sql<string | null>`min(${tasks.title}) filter (where ${statuses.category} not in ('concluido','cancelado') and ${tasks.dueOn} < ${today} and not ${GESTOR})`,
      })
      .from(tasks)
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .innerJoin(statuses, eq(statuses.id, tasks.statusId))
      .where(inArray(projects.accountId, accountIds))
      .groupBy(projects.accountId),
    db
      .select({ accountId: projects.accountId, title: tasks.title, openedAt: taskBlocks.openedAt, waitingOn: taskBlocks.waitingOn })
      .from(taskBlocks)
      .innerJoin(tasks, eq(tasks.id, taskBlocks.taskId))
      .innerJoin(projects, eq(projects.id, tasks.projectId))
      .where(and(inArray(projects.accountId, accountIds), isNull(taskBlocks.resolvedAt))),
    db
      .select({ accountId: healthSignals.accountId, level: healthSignals.level, reason: taxonomyValues.label })
      .from(healthSignals)
      .innerJoin(taxonomyValues, eq(taxonomyValues.id, healthSignals.reasonId))
      .where(and(inArray(healthSignals.accountId, accountIds), isNull(healthSignals.resolvedAt))),
    // Conversa registrada ou tarefa de contato concluída (reunião, contato, sessão): as duas contam.
    // shortcut: o tipo é reconhecido pelo ícone; se surgir um tipo novo de contato, vale um campo próprio no tipo.
    db.execute<{ accountId: number; last: string }>(sql`
      select account_id as "accountId", max(at)::text as last from (
        select account_id, at from interactions where at <= now()
        union all
        select p.account_id, t.completed_at from tasks t join projects p on p.id = t.project_id join task_types y on y.id = t.type_id
        where t.completed_at is not null and y.icon in ('reuniao', 'conversas', 'pessoas')
      ) c where account_id in (${sql.join(accountIds.map((id) => sql`${id}`), sql`, `)}) group by account_id`).then((r) => [...r]),
    // Mensalidade vencida e não paga: quem cuida da conta precisa saber, mesmo sem ver o Financeiro.
    db.execute<{ accountId: number; oldest: string }>(sql`
      select e.account_id as "accountId", min(e.due_on)::text as oldest from ledger_entries e
      where e.kind = 'receita' and e.canceled_at is null and e.due_on < ${today}::date
        and e.account_id in (${sql.join(accountIds.map((id) => sql`${id}`), sql`, `)})
        and e.amount_cents > coalesce((select sum(s.amount_cents) from settlements s where s.entry_id = e.id and s.reversed_at is null), 0)
      group by e.account_id`).then((r) => [...r]),
  ]);

  return rows.map((row) => {
    const own = items.filter((item) => item.accountId === row.id);
    const active = own.filter((item) => item.contractStatus === 'ativo' && item.phase !== 'encerrado' && (!item.itemEnd || item.itemEnd >= today));
    const mrrCents = active.filter((item) => item.billing === 'mensal').reduce((sum, item) => sum + item.amount, 0);
    const stats = taskStats.find((stat) => stat.accountId === row.id);
    const causes: HealthCause[] = [];
    let health: Health = 'boa';

    const ending = active.filter((item) => item.endOn && !item.autoRenew && item.endOn <= addDays(today, 30));
    const nextContractEnd = active.map((item) => item.endOn).filter(Boolean).sort()[0] ?? null;
    for (const signal of signals.filter((signal) => signal.accountId === row.id)) {
      causes.push({ kind: 'sinal', label: signal.reason });
      health = signal.level === 'risco' ? 'risco' : health === 'boa' ? 'atencao' : health;
    }
    if (ending.length) {
      health = 'risco';
      causes.push({ kind: 'contrato', label: `Contrato termina em ${daysBetween(today, ending[0].endOn!)} dias, sem renovação automática` });
    }
    if (stats?.late) {
      if (health === 'boa') health = 'atencao';
      causes.push({ kind: 'atraso', label: stats.late === 1 ? `${stats.lateTitle} está atrasada` : `${stats.late} tarefas atrasadas` });
    }
    const late = overdue.find((o) => o.accountId === row.id);
    if (late) {
      const days = daysBetween(late.oldest, today);
      // Poucos dias de atraso é normal (boleto compensando); a partir de 5 dias pede atenção.
      if (days >= 5) {
        if (health === 'boa') health = 'atencao';
        causes.push({ kind: 'cobranca', label: `Mensalidade vencida há ${plural(days, 'dia', 'dias')}` });
      }
    }
    for (const block of blocks.filter((block) => block.accountId === row.id)) {
      if (health === 'boa') health = 'atencao';
      causes.push({ kind: 'bloqueio', label: `${block.title}: aguardando ${block.waitingOn}` });
    }

    const lastSeen = lastContacts.find((contact) => contact.accountId === row.id)?.last;
    const silent = lastSeen ? daysBetween(String(lastSeen).slice(0, 10), today) : null;
    // Três semanas sem conversa nem reunião com um cliente ativo é sinal de conta esquecida.
    if (active.length && silent !== null && silent >= 21) {
      if (health === 'boa') health = 'atencao';
      causes.push({ kind: 'contato', label: `Sem contato há ${silent} dias` });
    }

    const status: AccountStatus = !active.length ? 'inativo' : health === 'risco' ? 'em_risco' : active.some((item) => item.phase === 'onboarding') ? 'onboarding' : 'ongoing';
    const last = lastContacts.find((contact) => contact.accountId === row.id)?.last;
    return {
      ...row,
      mrrCents,
      status,
      health,
      causes,
      services: active.map((item) => ({ name: item.service, phase: item.phase })),
      openTasks: stats?.open ?? 0,
      lateTasks: stats?.late ?? 0,
      lastContactDays: last ? daysBetween(String(last).slice(0, 10), today) : null,
      nextContractEnd,
    };
  });
}

export async function getAccount(me: Me, id: number): Promise<AccountSummary | null> {
  const [row] = await listAccounts(me, [id]);
  return row ?? null;
}

export async function accountOwners() {
  return db.selectDistinct({ id: people.id, name: people.name }).from(accounts).innerJoin(people, eq(people.id, accounts.ownerId)).orderBy(asc(people.name));
}

export const lastInteractionOrder = desc(interactions.at);
