import { and, asc, eq, inArray } from 'drizzle-orm';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { cx } from '@/components/cx';
import { RoutineEditor } from '@/components/routines/RoutineEditor';
import { PageHeader } from '@/components/ui';
import { db } from '@/db';
import { people, projectTemplates, services, spaces, taskTypes, templateSteps } from '@/db/schema';
import { canConfigure } from '@/lib/access';
import { getMe } from '@/lib/session';
import { AddGestorRoutine, ServiceSettings } from './ServiceSettings';

export default async function ServicoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ rotina?: string }> }) {
  const [{ id: raw }, { rotina }] = await Promise.all([params, searchParams]);
  const me = await getMe();
  if (!canConfigure(me)) notFound();
  const id = Number(raw);
  const [service] = await db.select().from(services).where(eq(services.id, id));
  if (!service) notFound();
  const [routines, sp, types, team] = await Promise.all([
    db.select().from(projectTemplates).where(eq(projectTemplates.serviceId, id)).orderBy(asc(projectTemplates.audience)),
    db.select().from(spaces).orderBy(asc(spaces.position)),
    db.select({ id: taskTypes.id, name: taskTypes.name, key: taskTypes.key }).from(taskTypes).orderBy(asc(taskTypes.name)),
    db.select({ id: people.id, name: people.name }).from(people).where(and(eq(people.active, true), eq(people.kind, 'humano'))).orderBy(asc(people.name)),
  ]);
  const audience = rotina === 'gestor' ? 'gestor' : 'responsavel';
  const current = routines.find((r) => r.audience === audience);
  const steps = current ? await db.select().from(templateSteps).where(inArray(templateSteps.templateId, [current.id])).orderBy(asc(templateSteps.position)) : [];
  // Passos da outra rotina do serviço, que um passo desta pode esperar.
  const other = routines.find((r) => r.audience !== audience);
  const otherSteps = other ? await db.select().from(templateSteps).where(eq(templateSteps.templateId, other.id)).orderBy(asc(templateSteps.position)) : [];
  const others = otherSteps.flatMap((st, i) => (st.kind === 'repetir' ? [] : [{ id: st.id, name: `${other!.name}, passo ${i + 1}: ${st.title}` }]));
  const tab = (key: 'responsavel' | 'gestor', label: string) => (
    <Link href={key === 'gestor' ? `?rotina=gestor` : '?'} scroll={false} aria-current={audience === key ? 'page' : undefined} className={cx('flex h-8 items-center rounded-full px-3 text-[13px] font-medium', audience === key ? 'bg-pri text-pri-fg' : 'text-fg-2 hover:bg-hover')}>
      {label}
    </Link>
  );

  return (
    <>
      <PageHeader eyebrow={<Link href="/ajustes" className="hover:text-fg">Ajustes · Serviços</Link>} title={service.name} />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-8 px-5 pt-4 pb-36 md:px-12">
        <ServiceSettings service={{ id: service.id, name: service.name, shortName: service.shortName, spaceId: service.spaceId, billingDefault: service.billingDefault, active: service.active }} spaces={sp.map((s) => ({ id: s.id, name: s.name }))} />
        <nav aria-label="Rotinas" className="flex flex-wrap items-center gap-1">
          {tab('responsavel', 'Rotina do responsável')}
          {tab('gestor', 'Rotina do gestor')}
        </nav>
        {current ? (
          <RoutineEditor
            key={current.id}
            routine={{ id: current.id, name: current.name, audience: current.audience }}
            steps={steps.map((st) => ({ id: st.id, position: st.position, kind: st.kind, title: st.title, delayDays: st.delayDays, taskTypeId: st.taskTypeId, assignee: st.assignee, assigneeId: st.assigneeId, jumpToStepId: st.jumpToStepId, endsOnboarding: st.endsOnboarding, checklist: st.checklist, parallel: st.parallel, cadence: st.cadence, waitForStepId: st.waitForStepId, icpRole: st.icpRole }))}
            others={others}
            types={types.filter((t) => t.key !== 'decisao').map(({ id, name }) => ({ id, name }))}
            people={team}
          />
        ) : (
          <AddGestorRoutine serviceId={service.id} audience={audience} />
        )}
      </div>
    </>
  );
}
