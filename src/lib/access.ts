import 'server-only';

import { and, asc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/db';
import { todayISO } from '@/lib/format';
import { accounts, environments, grants, memberships, pages, people, permissions, projects, roles, tasks } from '@/db/schema';
import type { Reach } from './reach';
import type { Me } from './session';

/** Configurável em Ajustes > Equipe. A diretoria sempre vê tudo. */

export async function reachOf(me: Me): Promise<Reach> {
  if (me.role === 'diretoria') return 'tudo';
  const [row] = await db
    .select({ scope: permissions.scope })
    .from(permissions)
    .innerJoin(roles, eq(roles.id, permissions.roleId))
    .where(and(eq(roles.key, me.role), eq(permissions.resource, 'conta'), eq(permissions.action, 'ver')))
    .limit(1);
  return row?.scope ?? 'proprio';
}

/** De quem a pessoa enxerga o trabalho: só dela, dela e de quem se reporta a ela, do time inteiro, ou de todos. */
export async function peopleInReach(me: Me): Promise<number[] | 'all'> {
  return peopleFor(me, await reachOf(me));
}

async function peopleFor(me: Me, reach: Reach): Promise<number[] | 'all'> {
  if (reach === 'tudo') return 'all';
  if (reach === 'proprio') return [me.id];
  const current = isNull(memberships.endOn);
  // shortcut: só quem se reporta direto; se surgir gestor de gestor, descer a árvore aqui.
  const rows = reach === 'subordinados'
    ? await db.select({ id: memberships.personId }).from(memberships).where(and(current, eq(memberships.supervisorId, me.id)))
    : await db.select({ id: memberships.personId }).from(memberships).where(and(current, inArray(memberships.departmentId, db.select({ id: memberships.departmentId }).from(memberships).where(and(current, eq(memberships.personId, me.id))))));
  return [...new Set([me.id, ...rows.map((r) => r.id)])];
}

/**
 * Quem vê o quê, sempre no servidor. Uma conta é visível se alguém ao alcance
 * da pessoa é titular dela, cuida de um serviço ou tem tarefa nela, ou se a
 * própria pessoa recebeu acesso pontual ainda válido.
 */
export async function visibleAccountIds(me: Me): Promise<number[] | 'all'> {
  const who = await peopleInReach(me);
  if (who === 'all') return 'all';
  const today = todayISO();
  const own = await db.select({ id: accounts.id }).from(accounts).where(inArray(accounts.ownerId, who));
  const granted = await db
    .select({ id: grants.objectId })
    .from(grants)
    .where(and(eq(grants.personId, me.id), eq(grants.objectType, 'conta'), or(isNull(grants.until), gte(grants.until, today))));
  const working = await db
    .selectDistinct({ id: projects.accountId })
    .from(projects)
    .where(and(sql`${projects.accountId} is not null`, or(inArray(projects.ownerId, who), inArray(projects.id, db.select({ id: tasks.projectId }).from(tasks).where(inArray(tasks.assigneeId, who))))));
  return [...new Set([...own, ...granted, ...working].map((row) => row.id!))];
}

/**
 * Editar a conta (empresa, contatos, listas) segue a permissão conta/editar do papel,
 * configurável em Ajustes > Equipe. Vale para contas de quem está nesse alcance como
 * dono ou responsável por um serviço; ter só uma tarefa na conta não dá direito de editar.
 */
export async function canEditAccount(me: Me, accountId: number): Promise<boolean> {
  if (me.role === 'diretoria') return true;
  const [row] = await db
    .select({ scope: permissions.scope })
    .from(permissions)
    .innerJoin(roles, eq(roles.id, permissions.roleId))
    .where(and(eq(roles.key, me.role), eq(permissions.resource, 'conta'), eq(permissions.action, 'editar')))
    .limit(1);
  const who = await peopleFor(me, row?.scope ?? 'proprio');
  if (who === 'all') return true;
  const [own] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, accountId), inArray(accounts.ownerId, who)));
  if (own) return true;
  const [serves] = await db.select({ id: projects.id }).from(projects).where(and(eq(projects.accountId, accountId), inArray(projects.ownerId, who))).limit(1);
  return Boolean(serves);
}

export async function canSeeAccount(me: Me, accountId: number): Promise<boolean> {
  const ids = await visibleAccountIds(me);
  return ids === 'all' || ids.includes(accountId);
}

/** Projetos visíveis: os das contas visíveis e os internos de quem está ao alcance. */
export async function visibleProjectIds(me: Me): Promise<number[] | 'all'> {
  const accountIds = await visibleAccountIds(me);
  if (accountIds === 'all') return 'all';
  const who = await peopleInReach(me);
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(or(accountIds.length ? inArray(projects.accountId, accountIds) : sql`false`, who === 'all' ? sql`true` : inArray(projects.ownerId, who)));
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

/** Por quem a pessoa pode filtrar as listas: quem está ao alcance dela, ela primeiro. */
export async function filterablePeople(me: Me): Promise<Array<{ id: number; name: string }>> {
  const who = await peopleInReach(me);
  const humans = and(eq(people.active, true), eq(people.kind, 'humano'));
  const list = await db.select({ id: people.id, name: people.name }).from(people).where(who === 'all' ? humans : and(humans, inArray(people.id, who))).orderBy(asc(people.name));
  return me.role === 'diretoria' ? list : [...list.filter((p) => p.id === me.id), ...list.filter((p) => p.id !== me.id)];
}
