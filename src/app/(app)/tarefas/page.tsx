import Link from 'next/link';
import { Suspense } from 'react';

import { cx } from '@/components/cx';
import { PageHeader } from '@/components/ui';
import { NewTaskButton } from '@/components/views/NewTask';
import { TaskViews } from '@/components/views/TaskViews';
import { getMe } from '@/lib/session';
import { listTasks, taskOptions } from '@/lib/tasks';

export const metadata = { title: 'Minhas tarefas' };

export default async function TarefasPage({ searchParams }: { searchParams: Promise<{ de?: string }> }) {
  const { de } = await searchParams;
  const me = await getMe();
  const team = de === 'equipe';
  const [rows, options] = await Promise.all([listTasks(me, team ? {} : { assigneeId: me.id }), taskOptions()]);
  const seg = (active: boolean) => cx('flex h-8 items-center rounded-full px-3 text-[13px] font-medium', active ? 'bg-fill text-fg' : 'text-fg-2 hover:bg-hover');
  return (
    <>
      <PageHeader
        title={team ? 'Tarefas da equipe' : 'Minhas tarefas'}
        actions={
          <>
            <nav aria-label="De quem" className="flex gap-1">
              <Link href="/tarefas" className={seg(!team)}>Minhas</Link>
              <Link href="/tarefas?de=equipe" className={seg(team)}>Da equipe</Link>
            </nav>
            <NewTaskButton />
          </>
        }
      />
      <div className="mx-auto w-full max-w-[1180px] px-5 pt-4 pb-36 md:px-12">
        <Suspense>
          <TaskViews rows={rows} options={options} defaultView="lista" storageKey={team ? 'equipe' : 'minhas'} />
        </Suspense>
      </div>
    </>
  );
}
