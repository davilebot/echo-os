'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition, type ReactNode } from 'react';

import { addStep, deleteRoutine, deleteStep, moveStep, renameRoutine } from '@/app/(app)/service-actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, SegmentedControl } from '@/components/ui';
import { shortDate } from '@/lib/format';
import { RoutineCanvas } from './RoutineCanvas';
import { cycleOf, cycleSentence, days, repeatLabel, Inserter, previewDates, StepForm, type EditorStep, type Option, type Result, type Run } from './routine-parts';

export type { EditorStep } from './routine-parts';

function Connector({ children }: { children?: ReactNode }) {
  return (
    <div className="relative flex h-9 items-center justify-center">
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line" />
      {children ? <span className="relative rounded-full bg-canvas px-2 text-[11.5px] text-fg-3">{children}</span> : null}
    </div>
  );
}

type Mode = 'canvas' | 'lista';

/**
 * Editor de rotina: o canvas é a vista principal (passos em linha, decisões e
 * ciclos como setas); a lista fica de alternativa para telas estreitas. Os dois
 * salvam sozinhos a cada mudança.
 */
export function RoutineEditor({ routine, steps, types, people, others = [] }: { routine: { id: number; name: string; audience: 'responsavel' | 'gestor' }; steps: EditorStep[]; types: Option[]; people: Option[]; others?: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [mode, setMode] = useState<Mode>('canvas');
  useEffect(() => {
    try {
      const saved = localStorage.getItem('echo-rotina-vista');
      if (saved === 'lista' || saved === 'canvas') setMode(saved);
      else if (window.innerWidth < 768) setMode('lista');
    } catch {}
  }, []);
  const choose = (m: Mode) => {
    setMode(m);
    try { localStorage.setItem('echo-rotina-vista', m); } catch {}
  };

  const run: Run = (action) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error);
      router.refresh();
    });

  const who = routine.audience === 'gestor' ? 'gestor do responsável' : 'responsável pelo serviço';

  return (
    <div className={cx('grid grid-cols-[minmax(0,1fr)] gap-6', pending && 'opacity-80')}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <input
          key={routine.name}
          defaultValue={routine.name}
          aria-label="Nome da rotina"
          onBlur={(e) => e.target.value !== routine.name && run(() => renameRoutine(routine.id, e.target.value))}
          className="min-w-0 flex-1 basis-60 rounded-ctl bg-transparent font-display text-[21px] font-semibold tracking-[-0.02em] outline-none focus:bg-sunken"
        />
        <Badge tone={routine.audience === 'gestor' ? 'lilac' : 'blue'}>Tarefas vão para o {who}</Badge>
        {routine.audience === 'gestor' ? (
          <button type="button" onClick={() => run(() => deleteRoutine(routine.id))} className="cursor-pointer text-[12.5px] text-fg-3 hover:text-bad">Remover rotina</button>
        ) : null}
        <SegmentedControl label="Vista da rotina" value={mode} onChange={choose} options={[{ value: 'canvas', label: 'Canvas' }, { value: 'lista', label: 'Lista' }]} />
      </div>
      {cycleSentence(steps) ? (
        <p className="-mt-2 flex items-start gap-2 text-[13px] leading-relaxed text-fg-2">
          <Icon name="relogio" className="mt-0.5 size-4 shrink-0 text-blue" />
          {cycleSentence(steps)}
        </p>
      ) : null}
      {mode === 'canvas' ? (
        <RoutineCanvas routineId={routine.id} steps={steps} types={types} people={people} who={who} run={run} others={others} />
      ) : (
        <RoutineList routine={routine} steps={steps} types={types} people={people} who={who} run={run} others={others} />
      )}
    </div>
  );
}

function RoutineList({ routine, steps, types, people, who, run, others }: { routine: { id: number }; steps: EditorStep[]; types: Option[]; people: Option[]; who: string; run: Run; others: Option[] }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const stepName = (id: number | null) => {
    const i = steps.findIndex((st) => st.id === id);
    return i < 0 ? null : `passo ${i + 1}`;
  };
  const preview = previewDates(steps);
  const cycle = cycleOf(steps);

  return (
    <div className={cx('grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_300px]')}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start">
        <div className="mx-auto mt-3 flex items-center gap-2 rounded-full bg-accent-soft px-4 py-2 text-[12.5px] font-medium text-accent">
          <Icon name="contrato" className="size-4" /> Começa quando o serviço entra no contrato
        </div>

        {steps.length === 0 ? (
          <>
            <Connector />
            <Inserter label="Adicionar o primeiro passo" onAdd={(kind) => run(() => addStep(routine.id, -1, kind))} />
          </>
        ) : null}

        {steps.map((st, i) => {
          const open = openId === st.id;
          const prev = i === 0 ? 'da assinatura' : 'do passo anterior';
          return (
            <div key={st.id} className="grid min-w-0 grid-cols-[minmax(0,1fr)]">
              {cycle && i === 0 && cycle.start > 0 ? <p className="caps mt-6 text-center">Uma vez, no começo</p> : null}
              {cycle && i === cycle.start ? <p className="caps mt-6 text-center !text-blue">Ciclo, repete {cycle.label}</p> : null}
              <Connector>{st.kind === 'repetir' ? null : st.waitForStepId ? `espera outra rotina, ${days(st.delayDays)} depois` : st.parallel ? `em paralelo, ${days(st.delayDays)} depois do mesmo ponto` : st.delayDays === 0 ? `no mesmo dia ${prev}` : `${days(st.delayDays)} depois ${prev}`}</Connector>
              <section className={cx('rounded-card bg-surface shadow-surface', open && 'ring-2 ring-accent-mark', st.kind === 'decisao' && 'border-l-4 border-lilac', st.kind === 'repetir' && 'border-l-4 border-blue-mark')}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className={cx('grid size-7 shrink-0 place-items-center text-[12px] font-semibold', st.kind === 'decisao' ? 'rotate-45 rounded-[6px] bg-lilac-soft text-lilac' : 'rounded-full bg-fill text-fg-2')}>
                    <span className={cx(st.kind === 'decisao' && '-rotate-45')}>{i + 1}</span>
                  </span>
                  <button type="button" onClick={() => setOpenId(open ? null : st.id)} className="min-w-0 flex-1 cursor-pointer text-left">
                    <span className="block truncate text-[14px] font-medium">{st.kind === 'repetir' ? `Repetir: volta ao ${stepName(st.jumpToStepId) ?? 'início'}, ${repeatLabel(st)}` : st.title}</span>
                    <span className="block truncate text-[12px] text-fg-3">
                      {st.kind === 'decisao'
                        ? `Sim: segue para o passo ${i + 2}. Não: ${st.jumpToStepId ? `vai para o ${stepName(st.jumpToStepId)}` : 'encerra a rotina'}.`
                        : st.kind === 'repetir'
                          ? 'Abre o próximo ciclo sozinho quando o anterior fecha.'
                          : [types.find((t) => t.id === st.taskTypeId)?.name, st.assignee === 'pessoa' ? people.find((p) => p.id === st.assigneeId)?.name : who, st.checklist.length ? `${st.checklist.length} itens no checklist` : null, st.endsOnboarding ? 'encerra o onboarding' : null].filter(Boolean).join(' · ')}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center">
                    <button type="button" aria-label="Subir" disabled={i === 0} onClick={() => run(() => moveStep(st.id, -1))} className="grid size-7 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover disabled:opacity-30">
                      <Icon name="chevron" className="size-3.5 -rotate-90" />
                    </button>
                    <button type="button" aria-label="Descer" disabled={i === steps.length - 1} onClick={() => run(() => moveStep(st.id, 1))} className="grid size-7 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover disabled:opacity-30">
                      <Icon name="chevron" className="size-3.5 rotate-90" />
                    </button>
                    <button type="button" aria-label="Apagar passo" onClick={() => run(() => deleteStep(st.id))} className="grid size-7 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover hover:text-bad">
                      <Icon name="fechar" className="size-3.5" />
                    </button>
                  </div>
                </div>

                {open ? (
                  <div className="border-t border-line-soft px-5 py-5">
                    <StepForm st={st} index={i} steps={steps} types={types} people={people} who={who} run={run} others={others} />
                  </div>
                ) : null}
              </section>
              {st.kind === 'decisao' && st.jumpToStepId ? (
                <p className="mt-1.5 text-center text-[11.5px] text-lilac">Não: {stepName(st.jumpToStepId)}</p>
              ) : null}
              {st.kind !== 'repetir' ? (
                <>
                  <Connector />
                  <Inserter label="Adicionar depois deste" onAdd={(kind) => run(() => addStep(routine.id, st.position, kind))} />
                </>
              ) : null}
            </div>
          );
        })}
        {steps.length && steps.at(-1)!.kind !== 'repetir' ? (
          <>
            <Connector />
            <p className="mx-auto rounded-full bg-fill px-4 py-1.5 text-[12px] text-fg-3">Fim da rotina</p>
          </>
        ) : null}
      </div>

      <aside className="grid min-w-0 content-start gap-2 lg:sticky lg:top-24">
        <h3 className="caps">Prévia se começasse hoje</h3>
        <ol className="grid gap-1 rounded-card bg-surface p-3 shadow-surface text-[12.5px]">
          {preview.length ? (
            preview.map((p) => (
              <li key={p.id} className="flex gap-2">
                <span className="w-[4.75rem] shrink-0 whitespace-nowrap text-fg-3 tabular-nums">{shortDate(p.date)}</span>
                <span className={cx('min-w-0', p.kind === 'decisao' && 'text-lilac', p.kind === 'repetir' && 'text-fg-3')}>{p.title}</span>
              </li>
            ))
          ) : (
            <li className="text-fg-3">Adicione passos para ver as datas.</li>
          )}
        </ol>
        <p className="px-1 text-[11.5px] leading-relaxed text-fg-4">A prévia supõe resposta sim em cada decisão. Na prática, o prazo de cada passo conta da conclusão real do anterior.</p>
      </aside>
    </div>
  );
}
