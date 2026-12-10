'use client';

import { useState } from 'react';

import { updateStep } from '@/app/(app)/service-actions';
import { Icon, type IconName } from '@/components/icons';
import { Button } from '@/components/ui';
import { addDays, todayISO } from '@/lib/format';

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
  parallel: boolean;
  cadence: 'apos_conclusao' | 'mesmo_dia' | 'apos_primeira_entrega';
  waitForStepId: number | null;
  icpRole: 'montar' | 'aprovar' | null;
};

export const CADENCE: Record<EditorStep['cadence'], string> = {
  apos_conclusao: 'Depois que o ciclo fecha',
  mesmo_dia: 'Todo mês, no mesmo dia',
  apos_primeira_entrega: 'Depois da primeira parcial',
};

/** Como o "repetir" aparece em uma linha. */
export function repeatLabel(st: EditorStep) {
  if (st.cadence === 'mesmo_dia') return 'todo mês, no mesmo dia';
  if (st.cadence === 'apos_primeira_entrega') return `${days(st.delayDays)} depois da primeira parcial`;
  return `depois de ${days(st.delayDays)}`;
}
/** Onde o ciclo começa e termina (índices), pelo primeiro "repetir". */
export function cycleOf(steps: EditorStep[]) {
  const end = steps.findIndex((st) => st.kind === 'repetir');
  if (end < 0) return null;
  const start = Math.max(0, steps.findIndex((st) => st.id === steps[end].jumpToStepId));
  return { start, end, label: repeatLabel(steps[end]) };
}

/** Uma frase dizendo o que acontece uma vez e o que se repete. */
export function cycleSentence(steps: EditorStep[]) {
  const c = cycleOf(steps);
  if (!steps.length) return null;
  if (!c) return 'Esta rotina roda uma vez, do primeiro ao último passo. Para repetir um trecho, adicione um passo Repetir no fim e escolha para qual passo ele volta.';
  const once = c.start === 0 ? '' : c.start === 1 ? 'O passo 1 acontece uma vez. ' : `Os passos 1 a ${c.start} acontecem uma vez. `;
  return `${once}Do passo ${c.start + 1} ao ${c.end} é o ciclo, que se repete ${c.label}.`;
}
export type Option = { id: number; name: string };
export type Result = { ok: true } | { ok: false; error: string };
export type Run = (action: () => Promise<Result>) => void;

export const KIND: Record<EditorStep['kind'], { label: string; icon: IconName }> = {
  passo: { label: 'Passo', icon: 'tarefa' },
  decisao: { label: 'Decisão', icon: 'setas' },
  repetir: { label: 'Repetir', icon: 'relogio' },
};

export const field = 'h-10 w-full rounded-ctl bg-sunken px-3 text-[13.5px] outline-none ring-1 ring-line ring-inset focus:ring-accent-mark';

export const days = (n: number) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

/** Prévia: começa hoje, responde "sim" em toda decisão, para no "repetir". */
export function previewDates(steps: EditorStep[]) {
  const out: Array<{ id: number; n: number; title: string; date: string; offset: number; kind: EditorStep['kind'] }> = [];
  let date = todayISO();
  let offset = 0;
  for (const [i, st] of steps.entries()) {
    if (st.kind === 'repetir') {
      const wait = st.cadence === 'mesmo_dia' ? 30 : st.delayDays;
      out.push({ id: st.id, n: i + 1, title: `Próximo ciclo volta ao passo ${steps.findIndex((x) => x.id === st.jumpToStepId) + 1 || 1} (${repeatLabel(st)})`, date: addDays(date, wait), offset: offset + wait, kind: st.kind });
      break;
    }
    if (st.parallel) {
      out.push({ id: st.id, n: i + 1, title: `${st.title} (em paralelo)`, date: addDays(date, st.delayDays), offset: offset + st.delayDays, kind: st.kind });
      continue;
    }
    date = addDays(date, st.delayDays);
    offset += st.delayDays;
    out.push({ id: st.id, n: i + 1, title: st.title, date, offset, kind: st.kind });
  }
  return out;
}

/** Botão "+" que abre a escolha do tipo de passo a inserir. */
export function Inserter({ onAdd, label, compact }: { onAdd: (kind: EditorStep['kind']) => void; label: string; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return open ? (
    <div className="flex items-center gap-1 rounded-full bg-surface p-1 shadow-pop">
      {(['passo', 'decisao', 'repetir'] as const).map((kind) => (
        <button key={kind} type="button" onClick={() => (setOpen(false), onAdd(kind))} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap hover:bg-hover">
          <Icon name={KIND[kind].icon} className="size-3.5" /> {KIND[kind].label}
        </button>
      ))}
      <button type="button" aria-label="Cancelar" onClick={() => setOpen(false)} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover">
        <Icon name="fechar" className="size-3.5" />
      </button>
    </div>
  ) : (
    <button type="button" aria-label={label} title={label} onClick={() => setOpen(true)} className={compact ? 'grid size-6 cursor-pointer place-items-center rounded-full bg-surface text-fg-3 shadow-surface hover:text-fg' : 'grid size-7 cursor-pointer place-items-center rounded-full bg-surface text-fg-3 shadow-surface hover:text-fg'}>
      <Icon name="mais" className="size-3.5" />
    </button>
  );
}

/** O formulário de um passo: o mesmo no canvas e na lista. Salva a cada mudança. */
export function StepForm({ st, index, steps, types, people, who, run, others = [] }: { st: EditorStep; index: number; steps: EditorStep[]; types: Option[]; people: Option[]; who: string; run: Run; others?: Option[] }) {
  const prev = st.waitForStepId ? 'do passo esperado' : index === 0 ? 'da assinatura' : 'do passo anterior';
  return (
    <div className="grid gap-5 text-[13.5px]">
      {st.kind !== 'repetir' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">{st.kind === 'decisao' ? 'Pergunta' : 'O que fazer'}</span>
          <input key={`t${st.id}${st.title}`} defaultValue={st.title} onBlur={(e) => e.target.value !== st.title && run(() => updateStep(st.id, { title: e.target.value }))} className={field} />
        </label>
      ) : null}
      {st.kind === 'repetir' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">Quando começa o próximo ciclo</span>
          <select value={st.cadence} onChange={(e) => run(() => updateStep(st.id, { cadence: e.target.value as EditorStep['cadence'] }))} className={field}>
            {Object.entries(CADENCE).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
          <span className="text-[12px] text-fg-4">
            {st.cadence === 'mesmo_dia'
              ? 'O passo para onde volta vence no mesmo dia do mês seguinte, mesmo se o anterior atrasou.'
              : st.cadence === 'apos_primeira_entrega'
                ? 'A primeira parcial registrada no passo para onde volta já abre o próximo ciclo, sem esperar o saldo fechar.'
                : 'O próximo ciclo começa quando este fecha.'}
          </span>
        </label>
      ) : null}
      {st.kind === 'repetir' && st.cadence === 'mesmo_dia' ? null : (
      <label className="grid gap-2">
        <span className="text-[12.5px] text-fg-3">{st.kind === 'repetir' ? 'Espera antes do próximo ciclo, em dias' : st.parallel ? 'Prazo, em dias depois do mesmo ponto que o passo anterior' : `Prazo, em dias depois ${prev}`}</span>
        <input key={`d${st.id}${st.delayDays}`} type="number" min={0} max={365} defaultValue={st.delayDays} onBlur={(e) => Number(e.target.value) !== st.delayDays && run(() => updateStep(st.id, { delayDays: Number(e.target.value) }))} className={field} />
      </label>
      )}
      {st.kind === 'passo' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">Tipo</span>
          <select value={st.taskTypeId ?? ''} onChange={(e) => run(() => updateStep(st.id, { taskTypeId: Number(e.target.value) }))} className={field}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      ) : null}
      {st.kind !== 'passo' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">{st.kind === 'decisao' ? 'Se a resposta for não' : 'Volta para'}</span>
          <select value={st.jumpToStepId ?? ''} onChange={(e) => run(() => updateStep(st.id, { jumpToStepId: e.target.value ? Number(e.target.value) : null }))} className={field}>
            {st.kind === 'decisao' ? <option value="">Encerra a rotina</option> : null}
            {steps.filter((o) => o.id !== st.id && o.kind !== 'repetir').map((o) => (
              <option key={o.id} value={o.id}>{`${st.kind === 'decisao' ? 'Vai para o ' : ''}passo ${steps.indexOf(o) + 1}: ${o.title}`}</option>
            ))}
          </select>
        </label>
      ) : null}
      {st.kind !== 'repetir' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">Quem faz</span>
          <select
            value={st.assignee === 'pessoa' ? String(st.assigneeId) : 'titular'}
            onChange={(e) => run(() => updateStep(st.id, e.target.value === 'titular' ? { assignee: 'titular', assigneeId: null } : { assignee: 'pessoa', assigneeId: Number(e.target.value) }))}
            className={field}
          >
            <option value="titular">O {who}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      ) : null}
      {st.kind !== 'repetir' ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">Ligação com o ICP</span>
          <select value={st.icpRole ?? ''} onChange={(e) => run(() => updateStep(st.id, { icpRole: (e.target.value || null) as EditorStep['icpRole'] }))} className={field}>
            <option value="">Nenhuma</option>
            {st.kind === 'passo' ? <option value="montar">Montar o ICP: a tarefa leva ao ICP do cliente</option> : null}
            {st.kind === 'decisao' ? <option value="aprovar">Aprovação do ICP: responde Sim quando o ICP for aprovado</option> : null}
          </select>
        </label>
      ) : null}
      {st.kind === 'passo' && others.length ? (
        <label className="grid gap-2">
          <span className="text-[12.5px] text-fg-3">Espera outra rotina</span>
          <select value={st.waitForStepId ?? ''} onChange={(e) => run(() => updateStep(st.id, { waitForStepId: e.target.value ? Number(e.target.value) : null }))} className={field}>
            <option value="">Não espera, segue o prazo</option>
            {others.map((o) => <option key={o.id} value={o.id}>{`Espera concluir: ${o.name}`}</option>)}
          </select>
          <span className="text-[12px] text-fg-4">A tarefa só aparece quando o passo escolhido for concluído, e o prazo conta dali.</span>
        </label>
      ) : null}
      {st.kind === 'passo' && index > 0 ? (
        <label className="flex items-start gap-2.5">
          <input type="checkbox" checked={st.parallel} onChange={(e) => run(() => updateStep(st.id, { parallel: e.target.checked }))} className="mt-0.5 size-4 accent-[var(--pri)]" />
          <span>
            Em paralelo com o passo anterior
            <span className="block text-[12px] text-fg-4">Começa do mesmo ponto e a rotina segue sem esperar este passo.</span>
          </span>
        </label>
      ) : null}
      {st.kind === 'passo' ? (
        <label className="flex items-center gap-2.5">
          <input type="checkbox" checked={st.endsOnboarding} onChange={(e) => run(() => updateStep(st.id, { endsOnboarding: e.target.checked }))} className="size-4 accent-[var(--pri)]" />
          Concluir este passo encerra o onboarding
        </label>
      ) : null}
      {st.kind === 'passo' ? <ChecklistEditor items={st.checklist} onChange={(checklist) => run(() => updateStep(st.id, { checklist }))} /> : null}
    </div>
  );
}

function ChecklistEditor({ items, onChange }: { items: EditorStep['checklist']; onChange: (items: EditorStep['checklist']) => void }) {
  const [text, setText] = useState('');
  return (
    <div className="grid gap-2">
      <span className="text-[12.5px] text-fg-3">Checklist da tarefa</span>
      {items.map((item, i) => (
        <div key={`${item.text}${i}`} className="flex items-center gap-2.5 rounded-ctl bg-sunken px-3 py-2">
          <span className="min-w-0 flex-1 truncate">{item.text}</span>
          <label className="flex items-center gap-1.5 text-[12px] text-fg-3">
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
