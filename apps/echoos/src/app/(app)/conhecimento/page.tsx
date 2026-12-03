import { asc, desc, eq, sql } from 'drizzle-orm';
import { Suspense } from 'react';

import { db } from '@/db';
import { accounts, environments, mentions, organizations, pages, people } from '@/db/schema';
import { canConfigure, visibleAccountIds } from '@/lib/access';
import type { Area } from '@/lib/knowledge';
import { getMe } from '@/lib/session';
import { KnowledgeBrowser, type KnowledgeRow } from './KnowledgeBrowser';

export const metadata = { title: 'Conhecimento' };

/** O segundo cérebro: áreas à esquerda, páginas em tabela à direita. */
export default async function ConhecimentoPage() {
  const me = await getMe();
  const [envs, rows, visible] = await Promise.all([
    db.select().from(environments).orderBy(asc(environments.position), asc(environments.id)),
    db
      .select({
        id: pages.id,
        title: pages.title,
        kind: pages.kind,
        status: pages.status,
        areaId: pages.environmentId,
        entityType: pages.entityType,
        entityId: pages.entityId,
        client: organizations.tradeName,
        updatedAt: pages.updatedAt,
        archivedAt: pages.archivedAt,
        ownerId: pages.ownerId,
        owner: people.name,
        backlinks: sql<number>`(select count(*) from ${mentions} m where m.target_type = 'pagina' and m.target_id = ${pages.id})::int`,
      })
      .from(pages)
      .leftJoin(people, eq(people.id, pages.ownerId))
      .leftJoin(accounts, sql`${pages.entityType} = 'conta' and ${accounts.id} = ${pages.entityId}`)
      .leftJoin(organizations, eq(organizations.id, accounts.organizationId))
      .orderBy(desc(pages.updatedAt)),
    visibleAccountIds(me),
  ]);

  // O Pessoal dos outros não aparece; o próprio fica sempre por último na lista.
  const areas: Area[] = [
    ...envs.filter((e) => e.kind !== 'pessoal').map((e) => ({ id: e.id, name: e.name, kind: e.kind, mine: false })),
    ...envs.filter((e) => e.kind === 'pessoal' && e.ownerId === me.id).map((e) => ({ id: e.id, name: 'Pessoal', kind: e.kind, mine: true })),
  ];
  const areaIds = new Set(areas.map((a) => a.id));
  const list: KnowledgeRow[] = rows
    .filter((r) => {
      if (r.entityType === 'conta') return visible === 'all' || visible.includes(r.entityId!);
      return r.areaId === null || areaIds.has(r.areaId);
    })
    .map(({ archivedAt, ownerId, ...r }) => ({ ...r, updatedAt: r.updatedAt.toISOString(), archived: Boolean(archivedAt), mine: ownerId === me.id }));

  return (
    <Suspense>
      <KnowledgeBrowser areas={areas} rows={list} canManage={canConfigure(me)} />
    </Suspense>
  );
}
