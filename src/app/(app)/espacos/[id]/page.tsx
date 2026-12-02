import { and, asc, eq, inArray } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';

import { Icon } from '@/components/icons';
import { PageHeader } from '@/components/ui';
import { TaskViews } from '@/components/views/TaskViews';
import { db } from '@/db';
import { projects, spaces } from '@/db/schema';
import { visibleProjectIds } from '@/lib/access';
import { getMe } from '@/lib/session';
import { listTasks, taskOptions } from '@/lib/tasks';

export default async function EspacoPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const me = await getMe();
  const [space] = await db.select().from(spaces).where(eq(spaces.id, id));
  if (!space) notFound();
  const visible = await visibleProjectIds(me);
  const list = await db.select().from(projects).where(and(eq(projects.spaceId, id), visible === 'all' ? undefined : inArray(projects.id, visible.length ? visible : [0]))).orderBy(asc(projects.name));
  const [rows, options] = await Promise.all([listTasks(me, { spaceId: id }), taskOptions()]);
  return (
    <>
      <PageHeader eyebrow="Espaço" title={space.name} />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-5 px-4 pt-2 pb-32 md:px-10">
        <div className="flex flex-wrap gap-2">
          {list.map((p) => (
            <Link key={p.id} href={`/projetos/${p.id}`} className="flex h-9 items-center gap-2 rounded-full bg-surface px-3.5 text-[13px] font-medium shadow-surface hover:bg-hover">
              <Icon name="espaco" className="size-4 text-fg-3" />
              {p.name}
            </Link>
          ))}
        </div>
        <Suspense>
          <TaskViews rows={rows} options={options} projectId={list.length === 1 ? list[0].id : undefined} storageKey={`espaco:${id}`} />
        </Suspense>
      </div>
    </>
  );
}
