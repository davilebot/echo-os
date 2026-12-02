import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { Suspense } from 'react';

import { CommandPalette } from '@/components/shell/CommandPalette';
import { Sidebar } from '@/components/shell/Sidebar';
import { TabBar } from '@/components/shell/TabBar';
import { TaskPanel } from '@/components/views/TaskPanel';
import { db } from '@/db';
import { accounts, favorites, notifications, organizations, projects, spaces, statuses, tasks } from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { getMe } from '@/lib/session';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();
  const visible = await visibleProjectIds(me);
  const projScope = visible === 'all' ? undefined : visible.length ? inArray(projects.id, visible) : sql`false`;

  const [[inbox], [mine], spaceRows, projectRows, favs] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.personId, me.id), isNull(notifications.readAt))),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).innerJoin(statuses, eq(statuses.id, tasks.statusId)).where(and(eq(tasks.assigneeId, me.id), sql`${statuses.category} not in ('concluido','cancelado')`)),
    db.select().from(spaces).orderBy(asc(spaces.position)),
    db.select({ id: projects.id, name: projects.name, spaceId: projects.spaceId }).from(projects).where(and(projScope, eq(projects.status, 'ativo'))).orderBy(asc(projects.name)),
    db.select({ id: favorites.entityId, type: favorites.entityType, label: organizations.tradeName }).from(favorites).leftJoin(accounts, and(eq(favorites.entityType, 'conta'), eq(accounts.id, favorites.entityId))).leftJoin(organizations, eq(organizations.id, accounts.organizationId)).where(eq(favorites.personId, me.id)).orderBy(asc(favorites.position)),
  ]);

  const shell = {
    me: { name: me.name, roleName: me.roleName },
    inbox: inbox.n,
    myTasks: mine.n,
    favorites: favs.filter((f) => f.type === 'conta' && f.label).map((f) => ({ href: `/clientes/${f.id}`, label: f.label!, icon: 'estrela' as const })),
    spaces: spaceRows.map((space) => ({ id: space.id, name: space.name, projects: projectRows.filter((p) => p.spaceId === space.id) })).filter((space) => space.projects.length || me.role === 'diretoria'),
    settings: me.role === 'diretoria',
  };

  return (
    <>
      <Sidebar {...shell} />
      <main className="min-h-dvh md:pl-[264px]">{children}</main>
      <TabBar {...shell} />
      <CommandPalette />
      <Suspense>
        <TaskPanel />
      </Suspense>
    </>
  );
}
