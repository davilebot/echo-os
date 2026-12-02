import { eq } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { cx } from '@/components/cx';
import { Badge, PageHeader } from '@/components/ui';
import { TaskViews } from '@/components/views/TaskViews';
import { db } from '@/db';
import { people, projects, spaces } from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { shortDate } from '@/lib/format';
import { getMe } from '@/lib/session';
import { listTasks, taskOptions } from '@/lib/tasks';
import { RoutineTrack } from '@/components/routines/RoutineTrack';
import { routineTracks } from '@/lib/routine-engine';

export default async function ProjetoPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const me = await getMe();
  const visible = await visibleProjectIds(me);
  if (!id || (visible !== 'all' && !visible.includes(id))) notFound();
  const [row] = await db.select({ p: projects, space: spaces.name, spaceId: spaces.id, owner: people.name }).from(projects).innerJoin(spaces, eq(spaces.id, projects.spaceId)).leftJoin(people, eq(people.id, projects.ownerId)).where(eq(projects.id, id));
  if (!row) notFound();
  const [rows, options, tracks] = await Promise.all([listTasks(me, { projectId: id }), taskOptions(), routineTracks(db, id)]);
  const open = rows.filter((r) => !r.done).length;
  return (
    <>
      <PageHeader
        eyebrow={<Link href={`/espacos/${row.spaceId}`} className="hover:text-fg">{row.space}</Link>}
        title={row.p.name}
        actions={
          <span className="flex flex-wrap items-center gap-2 text-[13px] text-fg-3">
            {row.p.accountId ? <Link href={`/clientes/${row.p.accountId}`} className="mention">Ver cliente</Link> : null}
            <Badge tone={row.p.status === 'ativo' ? 'green' : 'gray'} dot>{row.p.status === 'ativo' ? 'Ativo' : row.p.status}</Badge>
            {row.owner ? <span>{row.owner}</span> : null}
            <span>· {open} abertas de {rows.length}</span>
            {row.p.startOn ? <span>· desde {shortDate(row.p.startOn)}</span> : null}
          </span>
        }
      />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-5 px-4 pt-2 pb-32 md:px-10">
        {tracks.length ? (
          <section className={cx('grid grid-cols-[minmax(0,1fr)] gap-6 rounded-card bg-surface p-4 shadow-surface md:p-5', tracks.length > 1 && 'lg:grid-cols-2')}>
            {tracks.map((t) => <RoutineTrack key={t.id} track={t} href={(taskId) => `/projetos/${id}?tarefa=${taskId}`} />)}
          </section>
        ) : null}
        <Suspense>
          <TaskViews rows={rows} options={options} showAccount={false} projectId={id} storageKey={`projeto:${id}`} />
        </Suspense>
      </div>
    </>
  );
}
