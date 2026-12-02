import 'server-only';

import { and, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/db';
import { accounts, grants, projects } from '@/db/schema';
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
  return [...new Set([...own, ...granted].map((row) => row.id))];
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

export const canSeeMoney = (me: Me) => me.role === 'diretoria' || me.role === 'gestor';
export const canConfigure = (me: Me) => me.role === 'diretoria';
