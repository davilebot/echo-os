'use server';

import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';

import { db } from '@/db';
import { accounts, environments, organizations, pages, projects, tasks } from '@/db/schema';
import { visibleAccountIds, visibleProjectIds } from '@/lib/access';
import { getMe } from '@/lib/session';
import { cnpjLabel } from '@/lib/format';

export type SearchHit = { kind: 'conta' | 'tarefa' | 'pagina' | 'projeto' | 'pessoa' | 'contrato'; id: number; label: string; hint?: string; href: string };

/** A busca do ⌘K e das menções. Respeita a carteira de quem busca. */
export async function searchEverything(query: string, kinds?: SearchHit['kind'][]): Promise<SearchHit[]> {
  const me = await getMe();
  const q = `%${query.trim()}%`;
  const want = (kind: SearchHit['kind']) => !kinds || kinds.includes(kind);
  const accountIds = await visibleAccountIds(me);
  const projectIds = await visibleProjectIds(me);
  const accScope = accountIds === 'all' ? undefined : accountIds.length ? inArray(accounts.id, accountIds) : sql`false`;
  const projScope = projectIds === 'all' ? undefined : projectIds.length ? inArray(projects.id, projectIds) : sql`false`;

  const [accs, tsk, pgs, prj] = await Promise.all([
    want('conta')
      ? db.select({ id: accounts.id, label: organizations.tradeName, hint: organizations.cnpj }).from(accounts).innerJoin(organizations, eq(organizations.id, accounts.organizationId)).where(and(accScope, or(ilike(organizations.tradeName, q), ilike(organizations.cnpj, q)))).limit(6)
      : [],
    want('tarefa') && query.trim()
      ? db.select({ id: tasks.id, label: tasks.title, hint: projects.name }).from(tasks).innerJoin(projects, eq(projects.id, tasks.projectId)).where(and(projScope, ilike(tasks.title, q))).orderBy(desc(tasks.id)).limit(8)
      : [],
    want('pagina')
      ? db
          .select({ id: pages.id, label: pages.title, kind: pages.kind })
          .from(pages)
          .leftJoin(environments, eq(environments.id, pages.environmentId))
          .where(
            and(
              ilike(pages.title, q),
              isNull(pages.archivedAt),
              or(isNull(environments.kind), sql`${environments.kind} <> 'pessoal'`, eq(environments.ownerId, me.id)),
              or(isNull(pages.entityType), sql`${pages.entityType} <> 'conta'`, accountIds === 'all' ? sql`true` : accountIds.length ? inArray(pages.entityId, accountIds) : sql`false`),
            ),
          )
          .orderBy(desc(pages.updatedAt))
          .limit(6)
      : [],
    want('projeto') && query.trim() ? db.select({ id: projects.id, label: projects.name }).from(projects).where(and(projScope, ilike(projects.name, q))).limit(4) : [],
  ]);
  return [
    ...accs.map((a) => ({ kind: 'conta' as const, id: a.id, label: a.label, hint: a.hint ? cnpjLabel(a.hint) : undefined, href: `/clientes/${a.id}` })),
    ...tsk.map((t) => ({ kind: 'tarefa' as const, id: t.id, label: t.label, hint: t.hint, href: `/tarefas?tarefa=${t.id}` })),
    ...pgs.map((p) => ({ kind: 'pagina' as const, id: p.id, label: p.label, hint: p.kind, href: `/paginas/${p.id}` })),
    ...prj.map((p) => ({ kind: 'projeto' as const, id: p.id, label: p.label, href: `/projetos/${p.id}` })),
  ];
}
