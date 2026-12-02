'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';

import { addStep, deleteRoutine, deleteStep, moveStep, renameRoutine, updateStep } from '@/app/(app)/service-actions';
import { cx } from '@/components/cx';
import { Icon, type IconName } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Button } from '@/components/ui';
import { addDays, shortDate, todayISO } from '@/lib/format';

export type EditorStep = {
  id: number;
  position: number;
  kind: 'passo' | 'decisao' | 'repetir';
  title: string;
  delayDays: number;
  taskTypeId: number | null;
  assignee: 'titular' | 'pessoa';
  assigneeId: number | null;
  jumpToStepId: number | null;
  endsOnboarding: boolean;
  checklist: Array<{ text: string; required: boolean }>;
};
type Option = { id: number; name: string };
type Result = { ok: true } | { ok: false; error: string };

const KIND: Record<EditorStep['kind'], { label: string; icon: IconName }> = {
  passo: { label: 'Passo', icon: 'tarefa' },
  decisao: { label: 'Decisão', icon: 'setas' },
  repetir: { label: 'Repetir', icon: 'relogio' },
};

const field = 'h-9 w-full rounded-ctl bg-sunken px-3 text-[13px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

function Inserter({ onAdd, label }: { onAdd: (kind: EditorStep['kind']) => void; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex justify-center">
      {open ? (
        <div className="flex flex-wrap items-center justify-center gap-1.5 rounded-full bg-surface p-1 shadow-surface">
          {(['passo', 'decisao', 'repetir'] as const).map((kind) => (
            <button key={kind} type="button" onClick={() => (setOpen(false), onAdd(kind))} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium hover:bg-hover">
              <Icon name={KIND[kind].icon} className="size-3.5" /> {KIND[kind].label}
            </button>
          ))}
          <button type="button" aria-label="Cancelar" onClick={() => setOpen(false)} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover">
            <Icon name="fechar" className="size-3.5" />
          </button>
        </div>
      ) : (
        <button type="button" aria-label={label} title={label} onClick={() => setOpen(true)} className="grid size-7 cursor-pointer place-items-center rounded-full bg-surface text-fg-3 shadow-surface hover:text-fg">
          <Icon name="mais" className="size-3.5" />
        </button>
      )}
    </div>
  );
}

function Connector({ children }: { children?: ReactNode }) {
  return (
    <div className="relative flex h-9 items-center justify-center">
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-line" />
      {children ? <span className="relative rounded-full bg-canvas px-2 text-[11.5px] text-fg-3">{children}</span> : null}
    </div>
  );
}

/**
 * Editor de rotina em fluxo vertical: passos em ordem, decisões de sim ou não
 * com desvio, e "repetir" para fechar o ciclo. Salva sozinho a cada mudança.
 * Ao lado, a prévia das datas se o serviço entrasse no contrato hoje.
 */
export function RoutineEditor({ routine, steps, types, people }: { routine: { id: number; name: string; audience: 'responsavel' | 'gestor' }; steps: EditorStep[]; types: Option[]; people: Option[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [openId, setOpenId] = useState<number | null>(null);

  const run = (action: () => Promise<Result>) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error);
      router.refresh();
    });

  const who = routine.audience === 'gestor' ? 'gestor do responsável' : 'responsável pelo serviço';
  const stepName = (id: number | null) => {
    const i = steps.findIndex((st) => st.id === id);
    return i < 0 ? null : `passo ${i + 1}`;
  };

  // Prévia: começa hoje, responde "sim" em toda decisão, para no "repetir".
  const preview: Array<{ n: number; title: string; date: string; kind: EditorStep['kind'] }> = [];
  let date = todayISO();
  for (const [i, st] of steps.entries()) {
    if (st.kind === 'repetir') {
      preview.push({ n: i + 1, title: `Próximo ciclo volta ao ${stepName(st.jumpToStepId) ?? 'início'}`, date: addDays(date, st.delayDays), kind: st.kind });
      break;
    }
    date = addDays(date, st.delayDays);
    preview.push({ n: i + 1, title: st.title, date, kind: st.kind });
  }

  return (
    <div className={cx('grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_280px]', pending && 'opacity-80')}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <input
            defaultValue={routine.name}
            aria-label="Nome da rotina"
            onBlur={(e) => e.target.value !== routine.name && run(() => renameRoutine(routine.id, e.target.value))}
            className="min-w-0 flex-1 rounded-ctl bg-transparent font-display text-[18px] font-semibold tracking-[-0.02em] outline-none focus:bg-sunken"
          />
          <Badge tone={routine.audience === 'gestor' ? 'lilac' : 'blue'}>Tarefas vão para o {who}</Badge>
          {routine.audience === 'gestor' ? (
            <button type="button" onClick={() => run(() => deleteRoutine(routine.id))} className="cursor-pointer text-[12.5px] text-fg-3 hover:text-bad">Remover rotina</button>
          ) : null}
        </div>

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
              <Connector>{st.kind === 'repetir' ? null : st.delayDays === 0 ? `no mesmo dia ${prev}` : `${st.delayDays} ${st.delayDays === 1 ? 'dia' : 'dias'} depois ${prev}`}</Connector>
              <section className={cx('rounded-card bg-surface shadow-surface', open && 'ring-2 ring-accent-mark', st.kind === 'decisao' && 'border-l-4 border-lilac', st.kind === 'repetir' && 'border-l-4 border-blue-mark')}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <span className={cx('grid size-7 shrink-0 place-items-center text-[12px] font-semibold', st.kind === 'decisao' ? 'rotate-45 rounded-[6px] bg-lilac-soft text-lilac' : 'rounded-full bg-fill text-fg-2')}>
                    <span className={cx(st.kind === 'decisao' && '-rotate-45')}>{i + 1}</span>
                  </span>
                  <button type="button" onClick={() => setOpenId(open ? null : st.id)} className="min-w-0 flex-1 cursor-pointer text-left">
                    <span className="block truncate text-[14px] font-medium">{st.kind === 'repetir' ? `Repetir: volta ao ${stepName(st.jumpToStepId) ?? 'início'} depois de ${st.delayDays} dias` : st.title}</span>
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
                  <div className="grid gap-3 border-t border-line-soft px-4 py-4 text-[13px]">
                    {st.kind !== 'repetir' ? (
                      <label className="grid gap-1">
                        <span className="text-[12px] text-fg-3">{st.kind === 'decisao' ? 'Pergunta' : 'O que fazer'}</span>
                        <input defaultValue={st.title} onBlur={(e) => e.target.value !== st.title && run(() => updateStep(st.id, { title: e.target.value }))} className={field} />
                      </label>
                    ) : null}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="grid gap-1">
                        <span className="text-[12px] text-fg-3">{st.kind === 'repetir' ? 'Espera antes do próximo ciclo (dias)' : `Prazo, em dias depois ${prev}`}</span>
                        <input type="number" min={0} max={365} defaultValue={st.delayDays} onBlur={(e) => Number(e.target.value) !== st.delayDays && run(() => updateStep(st.id, { delayDays: Number(e.target.value) }))} className={field} />
                      </label>
                      {st.kind === 'passo' ? (
                        <label className="grid gap-1">
                          <span className="text-[12px] text-fg-3">Tipo</span>
                          <select value={st.taskTypeId ?? ''} onChange={(e) => run(() => updateStep(st.id, { taskTypeId: Number(e.target.value) }))} className={field}>
                            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                          </select>
                        </label>
                      ) : null}
                      {st.kind !== 'passo' ? (
                        <label className="grid gap-1">
                          <span className="text-[12px] text-fg-3">{st.kind === 'decisao' ? 'Se a resposta for não' : 'Volta para'}</span>
                          <select value={st.jumpToStepId ?? ''} onChange={(e) => run(() => updateStep(st.id, { jumpToStepId: e.target.value ? Number(e.target.value) : null }))} className={field}>
                            {st.kind === 'decisao' ? <option value="">Encerra a rotina</option> : null}
                            {steps.filter((o) => o.id !== st.id && o.kind !== 'repetir').map((o) => (
                              <option key={o.id} value={o.id}>{`${st.kind === 'decisao' ? 'Vai para o ' : ''}passo ${steps.indexOf(o) + 1}: ${o.title}`}</option>
                            ))}
                          </select>
                        </label>
                      ) : null}
                    </div>
                    {st.kind !== 'repetir' ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <label className="grid gap-1">
                          <span className="text-[12px] text-fg-3">Quem faz</span>
                          <select
                            value={st.assignee === 'pessoa' ? String(st.assigneeId) : 'titular'}
                            onChange={(e) => run(() => updateStep(st.id, e.target.value === 'titular' ? { assignee: 'titular', assigneeId: null } : { assignee: 'pessoa', assigneeId: Number(e.target.value) }))}
                            className={field}
                          >
                            <option value="titular">O {who}</option>
                            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                          </select>
                        </label>
                        {st.kind === 'passo' ? (
                          <label className="flex items-center gap-2 self-end pb-2">
                            <input type="checkbox" checked={st.endsOnboarding} onChange={(e) => run(() => updateStep(st.id, { endsOnboarding: e.target.checked }))} className="size-4 accent-[var(--pri)]" />
                            Concluir este passo encerra o onboarding
                          </label>
                        ) : null}
                      </div>
                    ) : null}
                    {st.kind === 'passo' ? <ChecklistEditor items={st.checklist} onChange={(checklist) => run(() => updateStep(st.id, { checklist }))} /> : null}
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
              <li key={p.n} className="flex gap-2">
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

function ChecklistEditor({ items, onChange }: { items: EditorStep['checklist']; onChange: (items: EditorStep['checklist']) => void }) {
  const [text, setText] = useState('');
  return (
    <div className="grid gap-1.5">
      <span className="text-[12px] text-fg-3">Checklist da tarefa</span>
      {items.map((item, i) => (
        <div key={`${item.text}${i}`} className="flex items-center gap-2 rounded-ctl bg-sunken px-3 py-1.5">
          <span className="min-w-0 flex-1 truncate">{item.text}</span>
          <label className="flex items-center gap-1 text-[12px] text-fg-3">
            <input type="checkbox" checked={item.required} onChange={(e) => onChange(items.map((x, j) => (j === i ? { ...x, required: e.target.checked } : x)))} className="size-3.5 accent-[var(--pri)]" />
            obrigatório
          </label>
          <button type="button" aria-label="Tirar item" onClick={() => onChange(items.filter((_, j) => j !== i))} className="cursor-pointer text-fg-4 hover:text-bad">
            <Icon name="fechar" className="size-3.5" />
          </button>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          onChange([...items, { text: text.trim(), required: false }]);
          setText('');
        }}
        className="flex gap-2"
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Adicionar item e Enter" className={field} />
        <Button type="submit" variant="secondary" size="sm">Adicionar</Button>
      </form>
    </div>
  );
}
