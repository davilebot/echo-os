import 'server-only';

import { and, asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/db';
import { accounts, environments, grants, memberships, pages, people, projects, tasks } from '@/db/schema';
import type { Me } from './session';

/**
 * Quem vê o quê, sempre no servidor. A diretoria vê tudo; o gestor vê as contas
 * de que é titular e as que recebeu por concessão ainda válida.
 */
export async function visibleAccountIds(me: Me): Promise<number[] | 'all'> {
  if (me.role === 'diretoria') return 'all';
  const today = new Date().toISOString().slice(0, 10);
  const own = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.ownerId, me.id));
  const granted = await db
    .select({ id: grants.objectId })
    .from(grants)
    .where(and(eq(grants.personId, me.id), eq(grants.objectType, 'conta'), or(isNull(grants.until), gte(grants.until, today))));
  // Quem cuida de um serviço na conta, ou tem tarefa nela, também enxerga a conta.
  const working = await db
    .selectDistinct({ id: projects.accountId })
    .from(projects)
    .where(and(sql`${projects.accountId} is not null`, or(eq(projects.ownerId, me.id), sql`exists (select 1 from ${tasks} t where t.project_id = ${projects.id} and t.assignee_id = ${me.id})`)));
  return [...new Set([...own, ...granted, ...working].map((row) => row.id!))];
}

export async function canSeeAccount(me: Me, accountId: number): Promise<boolean> {
  const ids = await visibleAccountIds(me);
  return ids === 'all' || ids.includes(accountId);
}

/** Projetos visíveis: os das contas visíveis, os internos dos quais é dono, e todos para a diretoria. */
export async function visibleProjectIds(me: Me): Promise<number[] | 'all'> {
  const accountIds = await visibleAccountIds(me);
  if (accountIds === 'all') return 'all';
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(or(accountIds.length ? inArray(projects.accountId, accountIds) : sql`false`, eq(projects.ownerId, me.id)));
  return rows.map((row) => row.id);
}

/** Página: pessoal só do dono; presa a cliente só para quem vê o cliente. */
export async function canSeePage(me: Me, pageId: number): Promise<boolean> {
  const [row] = await db.select({ page: pages, env: environments }).from(pages).leftJoin(environments, eq(environments.id, pages.environmentId)).where(eq(pages.id, pageId));
  if (!row) return false;
  if (row.env?.kind === 'pessoal') return row.env.ownerId === me.id;
  if (row.page.entityType === 'conta' && row.page.entityId) return canSeeAccount(me, row.page.entityId);
  return true;
}

export const canSeeMoney = (me: Me) => me.role === 'diretoria' || me.role === 'gestor';
export const canConfigure = (me: Me) => me.role === 'diretoria';

/**
 * Por quem a pessoa pode filtrar as listas: a diretoria filtra por qualquer um;
 * os demais por si e por quem se reporta a eles hoje no organograma.
 */
export async function filterablePeople(me: Me): Promise<Array<{ id: number; name: string }>> {
  const humans = and(eq(people.active, true), eq(people.kind, 'humano'));
  if (me.role === 'diretoria') return db.select({ id: people.id, name: people.name }).from(people).where(humans).orderBy(asc(people.name));
  const reports = await db
    .selectDistinct({ id: people.id, name: people.name })
    .from(memberships)
    .innerJoin(people, eq(people.id, memberships.personId))
    .where(and(eq(memberships.supervisorId, me.id), isNull(memberships.endOn), humans))
    .orderBy(asc(people.name));
  return [{ id: me.id, name: me.name }, ...reports.filter((p) => p.id !== me.id)];
}
