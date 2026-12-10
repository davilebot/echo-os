import { and, eq, isNull, sql } from 'drizzle-orm';
import { Suspense } from 'react';

import { CommandPalette } from '@/components/shell/CommandPalette';
import { Sidebar } from '@/components/shell/Sidebar';
import { TabBar } from '@/components/shell/TabBar';
import { NewTaskSheet } from '@/components/views/NewTask';
import { TaskPanel } from '@/components/views/TaskPanel';
import { db } from '@/db';
import { notifications, statuses, tasks } from '@/db/schema';
import { getMe } from '@/lib/session';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await getMe();

  const [[inbox], [mine]] = await Promise.all([
    db.select({ n: sql<number>`count(*)::int` }).from(notifications).where(and(eq(notifications.personId, me.id), isNull(notifications.readAt))),
    db.select({ n: sql<number>`count(*)::int` }).from(tasks).innerJoin(statuses, eq(statuses.id, tasks.statusId)).where(and(eq(tasks.assigneeId, me.id), sql`${statuses.category} not in ('concluido','cancelado')`)),
  ]);

  const shell = { me: { name: me.name, roleName: me.roleName }, inbox: inbox.n, myTasks: mine.n, settings: me.role === 'diretoria' };

  return (
    <>
      <Sidebar {...shell} />
      <main className="min-h-dvh md:pl-[260px]">{children}</main>
      <TabBar {...shell} />
      <CommandPalette />
      <Suspense>
        <TaskPanel />
        <NewTaskSheet />
      </Suspense>
    </>
  );
}
