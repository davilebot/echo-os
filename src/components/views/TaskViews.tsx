'use client';

import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useOptimistic, useState, useTransition } from 'react';

import { completeTask, createTask, moveTask, updateTask } from '@/app/(app)/task-actions';
import { cx } from '@/components/cx';
import { Icon, type IconName } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Badge, Select } from '@/components/ui';
import { addDays, daysBetween, dueLabel, initials, isFullDate, shiftedNote, shortDate, todayISO } from '@/lib/format';
import type { Options, TaskRow } from '@/lib/tasks';

export type ViewKind = 'quadro' | 'lista' | 'tabela' | 'calendario' | 'linha';
const VIEWS: Array<{ key: ViewKind; label: string; icon: IconName }> = [
  { key: 'quadro', label: 'Quadro', icon: 'quadro' },
  { key: 'lista', label: 'Lista', icon: 'lista' },
  { key: 'tabela', label: 'Tabela', icon: 'tabela' },
  { key: 'calendario', label: 'Calendário', icon: 'calendario' },
  { key: 'linha', label: 'Linha do tempo', icon: 'linha' },
];

const CATEGORY_DOT: Record<string, string> = {
  a_fazer: 'bg-fg-4',
  em_andamento: 'bg-blue-mark',
  bloqueado: 'bg-lilac',
  concluido: 'bg-ok',
  cancelado: 'bg-fg-4',
};

/** Abre a tarefa na folha lateral sem sair da visão. */
function useOpenTask() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (id: number) => {
    const next = new URLSearchParams(params);
    next.set('tarefa', String(id));
    router.push(`${pathname}?${next}`, { scroll: false });
  };
}

function Avatar({ name, size = 22 }: { name: string | null; size?: number }) {
  if (!name) return <span className="grid shrink-0 place-items-center rounded-full border border-dashed border-line text-fg-4" style={{ width: size, height: size }} title="Sem responsável" />;
  return (
    <span title={name} className="grid shrink-0 place-items-center rounded-full bg-[#d8e3f0] text-[10px] font-semibold text-[#27415f]" style={{ width: size, height: size }}>
      {initials(name)}
    </span>
  );
}

export function DueBadge({ task }: { task: Pick<TaskRow, 'due' | 'done'> }) {
  const label = dueLabel(task.due, task.done);
  if (!task.due) return <span className="text-[12px] text-fg-4">Sem prazo</span>;
  return label.tone === 'gray' ? <span className="text-[12px] text-fg-3 tabular-nums">{label.text}</span> : <Badge tone={label.tone}>{label.text}</Badge>;
}

function TaskMeta({ task, showAccount }: { task: TaskRow; showAccount: boolean }) {
  return (
    <span className="truncate text-[12px] text-fg-3">
      {showAccount && task.account ? `${task.account} · ` : ''}
      {task.service ?? task.project}
    </span>
  );
}

/* ---------------------------------------------------------------------------
   Quadro (arrastar muda o status)
   ------------------------------------------------------------------------ */

function BoardCard({ task, showAccount, onOpen }: { task: TaskRow; showAccount: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      className={cx(
        'grid cursor-pointer gap-2 rounded-inner bg-surface p-3 text-left shadow-surface transition-shadow hover:shadow-pop',
        isDragging && 'relative z-50 rotate-[1.5deg] shadow-pop',
        task.done && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2">
        <span className={cx('text-[13.5px] leading-snug font-medium', task.done && 'line-through decoration-fg-4')}>{task.title}</span>
      </div>
      <TaskMeta task={task} showAccount={showAccount} />
      <div className="flex items-center gap-2">
        <DueBadge task={task} />
        {task.blocked ? <Badge tone="lilac">Bloqueada</Badge> : null}
        {task.priorityTone && task.priorityTone !== 'gray' ? <Badge tone={task.priorityTone}>{task.priority}</Badge> : null}
        <span className="ml-auto flex items-center gap-2">
          {task.checklistTotal ? (
            <span className="flex items-center gap-1 text-[11.5px] text-fg-3 tabular-nums">
              <Icon name="hoje" className="size-3.5" />
              {task.checklistDone}/{task.checklistTotal}
            </span>
          ) : null}
          <Avatar name={task.assignee} />
        </span>
      </div>
    </div>
  );
}

function BoardColumn({ status, tasks, showAccount, onOpen, projectId }: { status: Options['statuses'][number]; tasks: TaskRow[]; showAccount: boolean; onOpen: (id: number) => void; projectId?: number }) {
  const { setNodeRef, isOver } = useDroppable({ id: `status-${status.id}` });
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const toast = useToast();
  return (
    <section ref={setNodeRef} aria-label={status.name} className={cx('flex min-w-[248px] flex-1 flex-col rounded-card bg-fill-soft p-1.5 transition-colors', isOver && 'bg-accent-soft ring-1 ring-accent-mark/40')}>
      <header className="flex items-center gap-2 px-2 pt-1.5 pb-2.5">
        <span className={cx('size-2 rounded-full', CATEGORY_DOT[status.category])} />
        <b className="text-[13px] font-semibold">{status.name}</b>
        <span className="text-[12px] font-semibold text-fg-3 tabular-nums">{tasks.length}</span>
        {projectId ? (
          <button type="button" onClick={() => setAdding(true)} aria-label={`Nova tarefa em ${status.name}`} className="ml-auto grid size-6 cursor-pointer place-items-center rounded-sm text-fg-3 hover:bg-fill hover:text-fg">
            <Icon name="mais" className="size-4" />
          </button>
        ) : null}
      </header>
      <div className="grid min-h-16 gap-1.5">
        {adding && projectId ? (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const result = await createTask({ projectId, title, statusId: status.id });
              if (!result.ok) toast(result.error);
              setTitle('');
              setAdding(false);
            }}
            className="rounded-inner bg-surface p-2 shadow-surface"
          >
            <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => !title && setAdding(false)} placeholder="Título da tarefa e Enter" className="h-8 w-full bg-transparent px-1 text-[13.5px] outline-none placeholder:text-fg-4" />
          </form>
        ) : null}
        {tasks.map((task) => (
          <BoardCard key={task.id} task={task} showAccount={showAccount} onOpen={() => onOpen(task.id)} />
        ))}
      </div>
    </section>
  );
}

function Board({ rows, options, showAccount, onOpen, projectId }: ViewProps) {
  const toast = useToast();
  const [, startTransition] = useTransition();
  const [optimistic, apply] = useOptimistic(rows, (state, move: { id: number; statusId: number }) => state.map((t) => (t.id === move.id ? { ...t, statusId: move.statusId } : t)));
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  // A coluna Concluída fica sempre: é onde se arrasta para concluir, mesmo com as concluídas ocultas.
  const columns = options.statuses.filter((s) => s.category !== 'cancelado');
  const onDragEnd = (event: DragEndEvent) => {
    const over = event.over?.id;
    if (!over) return;
    const statusId = Number(String(over).replace('status-', ''));
    const id = Number(event.active.id);
    if (rows.find((t) => t.id === id)?.statusId === statusId) return;
    startTransition(async () => {
      apply({ id, statusId });
      const result = await moveTask(id, statusId, null);
      if (!result.ok) toast(result.error);
    });
  };
  return (
    <DndContext id="echo-dnd" sensors={sensors} onDragEnd={onDragEnd}>
      <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-4 md:-mx-10 md:px-10">
        {columns
          .filter((s) => s.category !== 'cancelado')
          .map((status) => (
            <BoardColumn key={status.id} status={status} tasks={optimistic.filter((t) => t.statusId === status.id)} showAccount={showAccount} onOpen={onOpen} projectId={projectId} />
          ))}
      </div>
    </DndContext>
  );
}

/* ---------------------------------------------------------------------------
   Lista (agrupada por prazo, como a fila do Engagement)
   ------------------------------------------------------------------------ */

function groupByDue(rows: TaskRow[]) {
  const today = todayISO();
  const week = addDays(today, 7);
  const groups: Array<{ key: string; title: string; tone?: 'red'; rows: TaskRow[] }> = [
    { key: 'late', title: 'Atrasadas', tone: 'red', rows: [] },
    { key: 'today', title: 'Hoje', rows: [] },
    { key: 'blocked', title: 'Bloqueadas', rows: [] },
    { key: 'week', title: 'Próximos 7 dias', rows: [] },
    { key: 'later', title: 'Depois', rows: [] },
    { key: 'none', title: 'Sem prazo', rows: [] },
    { key: 'done', title: 'Concluídas', rows: [] },
  ];
  for (const t of rows) {
    // Como no Início: bloqueio espera alguém de fora, então não conta como atraso de quem faz.
    const g = t.done ? 'done' : t.blocked ? 'blocked' : !t.due ? 'none' : t.due < today ? 'late' : t.due === today ? 'today' : t.due <= week ? 'week' : 'later';
    groups.find((x) => x.key === g)!.rows.push(t);
  }
  for (const g of groups) g.rows.sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9') || b.priorityRank - a.priorityRank);
  return groups.filter((g) => g.rows.length);
}

/** Círculo de concluir na lista: marcar feito sem abrir a tarefa. Item obrigatório ou decisão abrem a tarefa com o aviso. */
function CompleteToggle({ task }: { task: TaskRow }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [checked, setChecked] = useState(false);
  const done = task.done || checked;
  return (
    <button
      type="button"
      disabled={done || pending}
      aria-label={done ? 'Concluída' : `Concluir ${task.title}`}
      title={done ? task.status : 'Concluir'}
      onClick={() =>
        start(async () => {
          setChecked(true);
          const result = await completeTask(task.id);
          if (result.ok) return toast('Tarefa concluída');
          setChecked(false);
          toast(result.error);
        })
      }
      className="group/check ml-1.5 grid size-9 shrink-0 cursor-pointer place-items-center rounded-full disabled:cursor-default"
    >
      <span
        className={cx(
          'grid size-[18px] place-items-center rounded-full ring-[1.5px] transition-[background-color,box-shadow,transform] duration-150 ease-out group-active/check:scale-90',
          done ? 'bg-ok text-white ring-ok' : task.category === 'em_andamento' ? 'text-transparent ring-blue-mark group-hover/check:text-blue-mark' : 'text-transparent ring-fg-4 group-hover/check:text-fg-3 group-hover/check:ring-fg-3',
        )}
      >
        <Icon name="hoje" className="size-3" />
      </span>
    </button>
  );
}

function List({ rows, showAccount, onOpen }: ViewProps) {
  return (
    <div className="grid gap-3">
      {groupByDue(rows).map((group, index) => (
        <section key={group.key} aria-label={group.title} className="overflow-hidden rounded-card bg-surface shadow-surface">
          <div className="flex items-center gap-2.5 border-b border-line-soft bg-sunken px-4 py-2.5">
            <span className={cx('grid size-5 place-items-center rounded-full text-[11px] font-semibold', index === 0 && group.key !== 'done' ? 'bg-pri text-pri-fg' : 'bg-fill text-fg-2')}>{index + 1}</span>
            <b className={cx('text-[13.5px] font-semibold', group.tone === 'red' && 'text-bad')}>{group.title}</b>
            <span className="text-[12px] font-semibold text-fg-3 tabular-nums">{group.rows.length}</span>
          </div>
          <ul className="p-2">
            {group.rows.map((task) => (
              <li key={task.id} className="flex items-center rounded-inner hover:bg-hover">
                <CompleteToggle task={task} />
                <button type="button" onClick={() => onOpen(task.id)} className="group grid min-w-0 flex-1 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3 pr-3.5 pl-1 text-left md:grid-cols-[minmax(0,1fr)_130px_150px_auto]">
                  <span className="grid min-w-0 gap-0.5">
                    <span className={cx('truncate text-[14px] font-medium', task.done && 'text-fg-3 line-through decoration-fg-4')}>{task.title}</span>
                    <TaskMeta task={task} showAccount={showAccount} />
                  </span>
                  <span className="hidden truncate text-[12.5px] text-fg-3 md:block">{task.status}</span>
                  <span className="hidden md:block">{task.blocked ? <Badge tone="lilac">Bloqueada</Badge> : <DueBadge task={task} />}</span>
                  <span className="flex items-center gap-3">
                    <span className="md:hidden">{task.blocked ? <Badge tone="lilac">Bloqueada</Badge> : <DueBadge task={task} />}</span>
                    <Avatar name={task.assignee} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Tabela (edição na célula)
   ------------------------------------------------------------------------ */

function CellSelect({ value, options, onChange, label }: { value: number | null; options: Array<{ id: number; name: string }>; onChange: (v: number | null) => void; label: string }) {
  return (
    <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} onClick={(e) => e.stopPropagation()} className="h-8 w-full cursor-pointer appearance-none rounded-[7px] bg-transparent px-2 text-[13px] hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600">
      <option value="">…</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.name}
        </option>
      ))}
    </select>
  );
}

function Table({ rows, options, showAccount, onOpen }: ViewProps) {
  const toast = useToast();
  const [sort, setSort] = useState<{ key: 'title' | 'due' | 'status' | 'priority'; dir: 1 | -1 }>({ key: 'due', dir: 1 });
  const sorted = useMemo(() => {
    const value = (t: TaskRow) => (sort.key === 'due' ? (t.due ?? '9999') : sort.key === 'priority' ? String(9 - t.priorityRank) : sort.key === 'status' ? t.status : t.title);
    return [...rows].sort((a, b) => value(a).localeCompare(value(b)) * sort.dir);
  }, [rows, sort]);
  const save = async (id: number, field: Parameters<typeof updateTask>[1], value: string | number | null) => {
    const result = await updateTask(id, field, value);
    if (!result.ok) toast(result.error);
    else if (result.moved) toast(shiftedNote(result.moved));
  };
  const th = (key: typeof sort.key | null, label: string, className = '') => (
    <th className={cx('px-2 py-2 text-left text-[11px] font-medium tracking-[0.08em] text-fg-3 uppercase', className)}>
      {key ? (
        <button type="button" className="cursor-pointer hover:text-fg" onClick={() => setSort((s) => ({ key, dir: s.key === key ? ((-s.dir) as 1 | -1) : 1 }))}>
          {label}
          {sort.key === key ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}
        </button>
      ) : (
        label
      )}
    </th>
  );
  return (
    <div className="overflow-x-auto rounded-card bg-surface shadow-surface">
      <table className="w-full min-w-[760px] border-separate border-spacing-0 text-[13px]">
        <thead className="sticky top-0 bg-sunken">
          <tr>
            {th('title', 'Tarefa', 'pl-4 w-[34%]')}
            {showAccount ? th(null, 'Cliente') : null}
            {th('status', 'Status')}
            {th(null, 'Responsável')}
            {th('due', 'Prazo')}
            {th('priority', 'Prioridade')}
            {th(null, 'Tipo')}
          </tr>
        </thead>
        <tbody>
          {sorted.map((t) => (
            <tr key={t.id} className="group hover:bg-hover">
              <td className="border-t border-line-soft py-1 pr-2 pl-4">
                <button type="button" onClick={() => onOpen(t.id)} className="flex w-full cursor-pointer items-center gap-2 text-left">
                  <span className={cx('size-2 shrink-0 rounded-full', CATEGORY_DOT[t.category])} />
                  <span className={cx('truncate font-medium', t.done && 'text-fg-3 line-through')}>{t.title}</span>
                  {t.lateDays ? <Badge tone="red">{t.lateDays}d</Badge> : null}
                </button>
              </td>
              {showAccount ? <td className="truncate border-t border-line-soft px-2 text-fg-2">{t.account ?? '—'}</td> : null}
              <td className="border-t border-line-soft px-1">
                <CellSelect label="Status" value={t.statusId} options={options.statuses} onChange={(v) => v && save(t.id, 'statusId', v)} />
              </td>
              <td className="border-t border-line-soft px-1">
                <CellSelect label="Responsável" value={t.assigneeId} options={options.people} onChange={(v) => save(t.id, 'assigneeId', v)} />
              </td>
              <td className="border-t border-line-soft px-1">
                <input type="date" aria-label="Prazo" defaultValue={t.dueOn ?? ''} onChange={(e) => (!e.target.value || isFullDate(e.target.value)) && save(t.id, 'dueOn', e.target.value || null)} className="h-8 rounded-[7px] bg-transparent px-2 text-[13px] tabular-nums hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600" />
              </td>
              <td className="border-t border-line-soft px-1">
                <CellSelect label="Prioridade" value={options.priorities.find((p) => p.name === t.priority)?.id ?? null} options={options.priorities} onChange={(v) => save(t.id, 'priorityId', v)} />
              </td>
              <td className="truncate border-t border-line-soft px-2 text-fg-3">{t.type}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Calendário (arrastar muda o prazo)
   ------------------------------------------------------------------------ */

function CalendarChip({ task, onOpen }: { task: TaskRow; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const tone = task.done ? 'bg-ok-soft text-ok' : task.lateDays ? 'bg-bad-soft text-bad' : task.category === 'em_andamento' ? 'bg-blue-soft text-blue' : 'bg-fill text-fg-2';
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} onClick={onOpen} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined} className={cx('cursor-pointer truncate rounded-[6px] px-1.5 py-0.5 text-[11.5px] font-medium', tone, isDragging && 'relative z-50 shadow-pop')} title={task.title}>
      {task.title}
    </div>
  );
}

function CalendarDay({ iso, tasks, inMonth, onOpen }: { iso: string; tasks: TaskRow[]; inMonth: boolean; onOpen: (id: number) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day-${iso}` });
  const today = iso === todayISO();
  return (
    <div ref={setNodeRef} className={cx('flex min-h-24 flex-col gap-1 border-t border-l border-line-soft p-1.5', !inMonth && 'bg-sunken/60', isOver && 'bg-accent-soft')}>
      <span className={cx('grid size-6 place-items-center self-end rounded-full text-[11.5px] tabular-nums', today ? 'bg-accent-mark font-semibold text-ink-900' : inMonth ? 'text-fg-2' : 'text-fg-4')}>{Number(iso.slice(8))}</span>
      {tasks.slice(0, 4).map((t) => (
        <CalendarChip key={t.id} task={t} onOpen={() => onOpen(t.id)} />
      ))}
      {tasks.length > 4 ? <span className="px-1 text-[11px] text-fg-3">+{tasks.length - 4}</span> : null}
    </div>
  );
}

function Calendar({ rows, onOpen }: ViewProps) {
  const toast = useToast();
  const [month, setMonth] = useState(() => todayISO().slice(0, 7));
  const [optimistic, apply] = useOptimistic(rows, (state, move: { id: number; due: string }) => state.map((t) => (t.id === move.id ? { ...t, due: move.due } : t)));
  const [, startTransition] = useTransition();
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const first = `${month}-01`;
  const startOffset = new Date(`${first}T12:00:00Z`).getUTCDay();
  const gridStart = addDays(first, -startOffset);
  const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const label = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${first}T12:00:00Z`));
  const shift = (n: number) => setMonth(addDays(`${month}-15`, n * 30).slice(0, 7));
  const onDragEnd = (event: DragEndEvent) => {
    const over = event.over?.id;
    if (!over) return;
    const due = String(over).replace('day-', '');
    const task = rows.find((t) => t.id === Number(event.active.id));
    if (!task || task.due === due) return;
    startTransition(async () => {
      apply({ id: task.id, due });
      const result = await updateTask(task.id, 'dueOn', due);
      if (!result.ok) toast(result.error);
      else if (result.moved) toast(shiftedNote(result.moved));
    });
  };
  return (
    <div className="overflow-hidden rounded-card bg-surface shadow-surface">
      <div className="flex items-center gap-2 px-4 py-3">
        <b className="text-[14px] font-semibold capitalize">{label}</b>
        <span className="ml-auto flex gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label="Mês anterior" className="grid size-8 cursor-pointer place-items-center rounded-ctl text-fg-2 hover:bg-fill-soft"><Icon name="voltar" className="size-4" /></button>
          <button type="button" onClick={() => setMonth(todayISO().slice(0, 7))} className="h-8 cursor-pointer rounded-ctl px-3 text-[12.5px] font-medium text-fg-2 hover:bg-fill-soft">Hoje</button>
          <button type="button" onClick={() => shift(1)} aria-label="Próximo mês" className="grid size-8 cursor-pointer place-items-center rounded-ctl text-fg-2 hover:bg-fill-soft"><Icon name="chevron" className="size-4" /></button>
        </span>
      </div>
      <div className="grid grid-cols-7 bg-sunken text-[11px] font-medium tracking-[0.08em] text-fg-3 uppercase">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => (
          <span key={d} className="px-2 py-1.5">{d}</span>
        ))}
      </div>
      <DndContext id="echo-dnd" sensors={sensors} onDragEnd={onDragEnd}>
        <div className="grid grid-cols-7">
          {days.map((iso) => (
            <CalendarDay key={iso} iso={iso} inMonth={iso.startsWith(month)} tasks={optimistic.filter((t) => t.due === iso)} onOpen={onOpen} />
          ))}
        </div>
      </DndContext>
      {optimistic.some((t) => !t.due && !t.done) ? <p className="border-t border-line-soft px-4 py-2.5 text-[12px] text-fg-3">{optimistic.filter((t) => !t.due && !t.done).length} sem prazo não aparecem no calendário.</p> : null}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Linha do tempo (Gantt simples: início até o prazo)
   ------------------------------------------------------------------------ */

function Timeline({ rows, onOpen, showAccount }: ViewProps) {
  const today = todayISO();
  const withDates = rows.filter((t) => t.due);
  const starts = withDates.map((t) => t.startOn ?? addDays(t.due!, -2));
  const from = addDays([today, ...starts].sort()[0], -2);
  const span = Math.max(28, daysBetween(from, [addDays(today, 21), ...withDates.map((t) => t.due!)].sort().at(-1)!) + 3);
  const W = 30;
  const days = Array.from({ length: span }, (_, i) => addDays(from, i));
  const groups = [...new Set(withDates.map((t) => (showAccount ? `${t.account ?? 'Interno'} · ${t.service ?? t.project}` : (t.service ?? t.project))))];
  return (
    <div className="overflow-hidden rounded-card bg-surface shadow-surface">
      <div className="overflow-x-auto">
        <div style={{ width: 260 + span * W }} className="relative">
          <div className="sticky top-0 z-10 flex bg-sunken text-[10.5px] text-fg-3">
            <div className="sticky left-0 z-10 w-[260px] shrink-0 bg-sunken px-4 py-2 font-medium tracking-[0.08em] uppercase">Tarefa</div>
            {days.map((d) => (
              <div key={d} style={{ width: W }} className={cx('shrink-0 py-2 text-center tabular-nums', d === today && 'font-semibold text-accent', [0, 6].includes(new Date(`${d}T12:00:00Z`).getUTCDay()) && 'text-fg-4')}>
                {Number(d.slice(8)) === 1 || d === from ? shortDate(d) : d.slice(8)}
              </div>
            ))}
          </div>
          <div className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-accent-mark/70" style={{ left: 260 + daysBetween(from, today) * W + W / 2 }} />
          {groups.map((group) => (
            <div key={group}>
              <div className="sticky left-0 w-[260px] truncate bg-surface px-4 pt-3 pb-1 text-[11px] font-medium tracking-[0.08em] text-fg-3 uppercase">{group}</div>
              {withDates
                .filter((t) => (showAccount ? `${t.account ?? 'Interno'} · ${t.service ?? t.project}` : (t.service ?? t.project)) === group)
                .sort((a, b) => a.due!.localeCompare(b.due!))
                .map((t) => {
                  const start = t.startOn ?? addDays(t.due!, -2);
                  const left = daysBetween(from, start) * W;
                  const width = Math.max(1, daysBetween(start, t.due!) + 1) * W;
                  const tone = t.done ? 'bg-ok/80' : t.lateDays ? 'bg-bad/80' : t.category === 'em_andamento' ? 'bg-blue-mark/80' : t.blocked ? 'bg-lilac/70' : 'bg-fg-4/60';
                  return (
                    <div key={t.id} className="flex h-9 items-center hover:bg-hover">
                      <button type="button" onClick={() => onOpen(t.id)} className="sticky left-0 z-[5] flex h-9 w-[260px] shrink-0 cursor-pointer items-center gap-2 bg-inherit px-4 text-left text-[13px]">
                        <span className={cx('size-2 shrink-0 rounded-full', CATEGORY_DOT[t.category])} />
                        <span className={cx('truncate', t.done && 'text-fg-3 line-through')}>{t.title}</span>
                      </button>
                      <div className="relative h-9 flex-1">
                        <button type="button" onClick={() => onOpen(t.id)} title={`${t.title} · ${shortDate(start)} a ${shortDate(t.due)}`} className={cx('absolute top-2 h-5 cursor-pointer rounded-full', tone)} style={{ left, width }} />
                      </div>
                    </div>
                  );
                })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   A barra das visões e os filtros
   ------------------------------------------------------------------------ */

type ViewProps = { rows: TaskRow[]; options: Options; showAccount: boolean; onOpen: (id: number) => void; projectId?: number; hideDone?: boolean };

/** Filtros das visões, no padrão das ferramentas de gestão: cada um lê da tarefa um par [valor, rótulo]. */
type FilterKey = 'responsavel' | 'status' | 'prioridade' | 'prazo' | 'cliente' | 'tipo';
const DUE_ORDER = ['atrasada', 'hoje', 'semana', 'depois', 'sem'];
function dueBucket(t: TaskRow, today: string): [string, string] {
  if (!t.due) return ['sem', 'Sem prazo'];
  if (!t.done && t.due < today) return ['atrasada', 'Atrasadas'];
  if (t.due === today) return ['hoje', 'Vencem hoje'];
  if (t.due <= addDays(today, 7)) return ['semana', 'Próximos 7 dias'];
  return ['depois', 'Mais adiante'];
}
const FILTERS: Array<{ key: FilterKey; label: string; pick: (t: TaskRow, today: string) => [string, string]; sort?: boolean }> = [
  { key: 'responsavel', label: 'Responsável', pick: (t) => (t.assigneeId ? [String(t.assigneeId), t.assignee ?? ''] : ['0', 'Sem responsável']), sort: true },
  { key: 'status', label: 'Status', pick: (t) => [String(t.statusId), t.status] },
  { key: 'prioridade', label: 'Prioridade', pick: (t) => (t.priority ? [t.priority, t.priority] : ['0', 'Sem prioridade']) },
  { key: 'prazo', label: 'Prazo', pick: dueBucket },
  { key: 'cliente', label: 'Cliente', pick: (t) => (t.accountId ? [String(t.accountId), t.account ?? ''] : ['0', 'Interno']), sort: true },
  { key: 'tipo', label: 'Tipo', pick: (t) => [String(t.typeId), t.type], sort: true },
];

export function TaskViews({ rows, options, showAccount = true, projectId, defaultView = 'quadro', storageKey }: { rows: TaskRow[]; options: Options; showAccount?: boolean; projectId?: number; defaultView?: ViewKind; storageKey: string }) {
  const onOpen = useOpenTask();
  const [view, setView] = useState<ViewKind>(defaultView);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Partial<Record<FilterKey, string>>>({});
  const [hideDone, setHideDone] = useState(true);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(`echoos:view:${storageKey}`) ?? 'null');
      if (saved?.view) setView(saved.view);
      if (typeof saved?.hideDone === 'boolean') setHideDone(saved.hideDone);
      if (saved?.picked) setPicked(saved.picked);
    } catch {}
  }, [storageKey]);
  useEffect(() => {
    try {
      localStorage.setItem(`echoos:view:${storageKey}`, JSON.stringify({ view, hideDone, picked }));
    } catch {}
  }, [view, hideDone, picked, storageKey]);

  const today = todayISO();
  const filters = FILTERS.filter((f) => showAccount || f.key !== 'cliente').map((f) => {
    const seen = new Map(rows.map((t) => f.pick(t, today)));
    const values = [...seen.entries()];
    if (f.sort) values.sort((a, b) => a[1].localeCompare(b[1]));
    if (f.key === 'prazo') values.sort((a, b) => DUE_ORDER.indexOf(a[0]) - DUE_ORDER.indexOf(b[0]));
    return { ...f, values };
  });
  // Um filtro guardado cujo valor sumiu da lista é ignorado, para nada ficar escondido sem aviso.
  const active = filters.filter((f) => picked[f.key] && f.values.some(([v]) => v === picked[f.key]));
  const filtered = rows.filter((t) => (!hideDone || !t.done || view === 'calendario') && active.every((f) => f.pick(t, today)[0] === picked[f.key]) && (!query || `${t.title} ${t.account ?? ''} ${t.project}`.toLowerCase().includes(query.toLowerCase())));
  const props: ViewProps = { rows: filtered, options, showAccount, onOpen, projectId, hideDone };

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-2 border-b border-line pb-px">
        <div role="tablist" aria-label="Visões" className="-mb-px flex min-w-0 max-w-full overflow-x-auto">
          {VIEWS.map((v) => (
            <button key={v.key} role="tab" type="button" aria-selected={view === v.key} onClick={() => setView(v.key)} className={cx('flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-2.5 text-[13px] font-medium transition-colors', view === v.key ? 'border-accent-mark text-fg' : 'border-transparent text-fg-3 hover:text-fg-2')}>
              <Icon name={v.icon} className="size-4" />
              {v.label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 pb-1.5">
          <label className="flex h-8 items-center gap-1.5 rounded-ctl bg-sunken px-2.5 ring-1 ring-line ring-inset">
            <Icon name="busca" className="size-3.5 text-fg-4" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar" aria-label="Filtrar tarefas" className="w-28 bg-transparent text-[12.5px] outline-none placeholder:text-fg-4" />
          </label>
          {filters.filter((f) => f.values.length > 1 || picked[f.key]).map((f) => (
            <Select key={f.key} aria-label={f.label} value={picked[f.key] ?? ''} onChange={(e) => setPicked((p) => ({ ...p, [f.key]: e.target.value || undefined }))} className={cx('h-8 !w-auto max-w-[168px] !text-[12.5px]', picked[f.key] && 'ring-fg-4')}>
              <option value="">{f.label}</option>
              {f.values.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </Select>
          ))}
          {active.length ? (
            <button type="button" onClick={() => setPicked({})} className="h-8 cursor-pointer rounded-ctl px-2.5 text-[12.5px] font-medium text-fg-3 hover:bg-fill-soft hover:text-fg">
              Limpar
            </button>
          ) : null}
          <button type="button" aria-pressed={!hideDone} onClick={() => setHideDone((v) => !v)} className={cx('h-8 cursor-pointer rounded-ctl px-2.5 text-[12.5px] font-medium', hideDone ? 'text-fg-3 hover:bg-fill-soft' : 'bg-fill text-fg')}>
            {hideDone ? 'Mostrar concluídas' : 'Ocultar concluídas'}
          </button>
        </div>
      </div>
      {filtered.length === 0 && view !== 'calendario' && view !== 'quadro' ? (
        <p className="rounded-card bg-surface px-6 py-10 text-center text-[13px] text-fg-3 shadow-surface">Nenhuma tarefa com esses filtros.</p>
      ) : view === 'quadro' ? (
        <Board {...props} />
      ) : view === 'lista' ? (
        <List {...props} />
      ) : view === 'tabela' ? (
        <Table {...props} />
      ) : view === 'calendario' ? (
        <Calendar {...props} />
      ) : (
        <Timeline {...props} />
      )}
    </div>
  );
}
