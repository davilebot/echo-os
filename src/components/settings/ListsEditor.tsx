'use client';

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from 'react';

import {
  addListValue,
  addTaskType,
  createList,
  deleteList,
  deleteListValue,
  renameFixedValue,
  renameListValue,
  reorderFixedValues,
  reorderListValues,
  setListValueActive,
  updateList,
  type FixedList,
} from '@/app/(app)/list-actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { useToast } from '@/components/toast';
import { Badge, Button, type BadgeTone } from '@/components/ui';
import { LIST_GROUPS, type ListGroup } from '@/lib/lists';

export type ListValue = {
  id: number;
  label: string;
  active: boolean;
  used: number;
  /** Coluna extra, só nas listas de tarefa: o comportamento que o sistema dá ao valor. */
  tag?: { text: string; tone: BadgeTone };
};

export type EditableList = {
  key: string;
  /** `taxonomia` para as listas comuns; as de tarefa têm regras próprias. */
  kind: 'taxonomia' | FixedList;
  name: string;
  description: string | null;
  group: ListGroup;
  /** Lista que nasce com o sistema: não se exclui. */
  system: boolean;
  values: ListValue[];
};

type Result = { ok: true } | { ok: false; error: string };

/** O que cada tipo de lista deixa fazer. As de tarefa têm regra no código, então são mais travadas. */
const RULES: Record<EditableList['kind'], { add: boolean; reorder: boolean; toggle: boolean; tagHeader?: string; note?: string }> = {
  taxonomia: { add: true, reorder: true, toggle: true },
  status: {
    add: false,
    reorder: true,
    toggle: false,
    tagHeader: 'Comportamento',
    note: 'O sistema usa o comportamento de cada status (aberta, parada, concluída) para prazos, painéis e rotinas. Por isso dá para renomear e reordenar, mas não criar nem desativar.',
  },
  prioridade: {
    add: false,
    reorder: true,
    toggle: false,
    tagHeader: 'Cor',
    note: 'A ordem define o que é mais urgente nas ordenações. Dá para renomear e reordenar; a cor e a quantidade ficam fixas.',
  },
  tipo_tarefa: {
    add: true,
    reorder: false,
    toggle: false,
    tagHeader: 'Uso',
    note: 'Dá para criar tipos e renomear todos. Os marcados como "Usado pela rotina" são os que o editor de rotinas cria sozinho.',
  },
};

/**
 * Listas editáveis de Ajustes: as listas à esquerda, a escolhida em tabela à
 * direita. Tudo salva na hora; desativar e excluir avisam com o resultado.
 */
export function ListsEditor({ lists }: { lists: EditableList[] }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [selected, setSelected] = useState(lists[0]?.key ?? '');
  const [creating, setCreating] = useState(false);
  const current = lists.find((l) => l.key === selected) ?? lists[0];

  useEffect(() => {
    const fromHash = decodeURIComponent(window.location.hash.replace(/^#lista=/, ''));
    if (fromHash && lists.some((l) => l.key === fromHash)) setSelected(fromHash);
  }, []); // só ao abrir a página

  const choose = (key: string) => {
    setSelected(key);
    setCreating(false);
    history.replaceState(null, '', `#lista=${encodeURIComponent(key)}`);
  };

  const run = (action: () => Promise<Result & { key?: string }>, message?: string) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error);
      else {
        if (message) toast(message);
        if (result.key) choose(result.key);
      }
      router.refresh();
    });

  const grouped = LIST_GROUPS.map((g) => ({ ...g, lists: lists.filter((l) => l.group === g.key) })).filter((g) => g.lists.length || g.key === 'livres');

  return (
    <div className={cx('grid gap-4 md:grid-cols-[232px_minmax(0,1fr)] md:items-start', pending && 'opacity-90')}>
      {/* Telas estreitas: as listas viram um seletor. */}
      <label className="grid gap-1 text-[12px] text-fg-3 md:hidden">
        Lista
        <select value={creating ? '' : current?.key} onChange={(e) => (e.target.value ? choose(e.target.value) : setCreating(true))} className="h-10 rounded-ctl bg-surface px-3 text-[14px] text-fg shadow-surface">
          {grouped.map((g) => (
            <optgroup key={g.key} label={g.name}>
              {g.lists.map((l) => <option key={l.key} value={l.key}>{l.name}</option>)}
            </optgroup>
          ))}
          <option value="">+ Nova lista</option>
        </select>
      </label>

      <nav aria-label="Listas" className="hidden gap-4 rounded-card bg-surface p-2 shadow-surface md:grid">
        {grouped.map((g) => (
          <div key={g.key} className="grid gap-0.5">
            <p className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-[0.06em] text-fg-4 uppercase">{g.name}</p>
            {g.lists.map((l) => {
              const active = l.values.filter((v) => v.active).length;
              return (
                <button
                  key={l.key}
                  type="button"
                  onClick={() => choose(l.key)}
                  aria-current={!creating && l.key === current?.key ? 'true' : undefined}
                  className="flex h-8 cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] text-fg-2 hover:bg-hover hover:text-fg aria-[current=true]:bg-selected aria-[current=true]:font-medium aria-[current=true]:text-fg"
                >
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  <span className="text-[11.5px] text-fg-4 tabular-nums">{active}</span>
                </button>
              );
            })}
            {g.key === 'livres' ? (
              <button
                type="button"
                onClick={() => setCreating(true)}
                aria-current={creating ? 'true' : undefined}
                className="flex h-8 cursor-pointer items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] text-accent hover:bg-hover aria-[current=true]:bg-selected"
              >
                <Icon name="mais" className="size-3.5" />
                Nova lista
              </button>
            ) : null}
          </div>
        ))}
      </nav>

      {creating ? (
        <NewList onCancel={() => setCreating(false)} onCreate={(name, description) => run(() => createList({ name, description }), `Lista "${name}" criada.`)} />
      ) : current ? (
        <ListTable key={current.key} list={current} run={run} />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Uma lista em tabela
   ------------------------------------------------------------------------ */

function ListTable({ list, run }: { list: EditableList; run: (action: () => Promise<Result>, message?: string) => void }) {
  const [order, setOrder] = useState(list.values);
  const [editing, setEditing] = useState(false);
  useEffect(() => setOrder(list.values), [list.values]);

  const rules = RULES[list.kind];
  const inactive = order.filter((v) => !v.active).length;

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const next = arrayMove(order, order.findIndex((v) => v.id === active.id), order.findIndex((v) => v.id === over.id));
    setOrder(next);
    const ids = next.map((v) => v.id);
    run(() => (list.kind === 'taxonomia' ? reorderListValues(list.key, ids) : reorderFixedValues(list.kind as 'status' | 'prioridade', ids)));
  };

  const rename = (id: number, label: string) => run(() => (list.kind === 'taxonomia' ? renameListValue(id, label) : renameFixedValue(list.kind as FixedList, id, label)));
  const add = (label: string) => run(() => (list.kind === 'taxonomia' ? addListValue(list.key, label) : addTaskType(label)));

  return (
    <section className="overflow-hidden rounded-card bg-surface shadow-surface">
      <header className="grid gap-1 border-b border-line-soft px-5 py-4 md:px-6">
        {editing ? (
          <ListForm
            initial={{ name: list.name, description: list.description ?? '' }}
            submitLabel="Salvar"
            onCancel={() => setEditing(false)}
            onSubmit={(name, description) => {
              setEditing(false);
              run(() => updateList(list.key, { name, description }));
            }}
          />
        ) : (
          <>
            <div className="flex items-center gap-2">
              <h3 className="text-[15px] font-semibold tracking-[-0.01em]">{list.name}</h3>
              {inactive ? <Badge>{inactive} {inactive === 1 ? 'inativo' : 'inativos'}</Badge> : null}
              {list.kind === 'taxonomia' ? (
                <span className="ml-auto">
                  <MoreMenu
                    label={`Mais ações da lista ${list.name}`}
                    items={[
                      { label: 'Renomear lista', onSelect: () => setEditing(true) },
                      ...(!list.system ? [{ label: 'Excluir lista', danger: true, onSelect: () => run(() => deleteList(list.key), `Lista "${list.name}" excluída.`) }] : []),
                    ]}
                  />
                </span>
              ) : null}
            </div>
            {list.description ? <p className="text-[13px] text-fg-3">{list.description}</p> : null}
            {rules.note ? <p className="text-[12.5px] text-fg-3">{rules.note}</p> : null}
          </>
        )}
      </header>

      <DndContext id={`lista-${list.key}`} sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] border-separate border-spacing-0 text-[13px]">
            <thead className="bg-sunken text-left text-[12px] text-fg-3">
              <tr>
                <th className="w-9 py-2 pl-3 font-medium"><span className="sr-only">Ordem</span></th>
                <th className="py-2 pr-2 font-medium">Valor</th>
                {rules.tagHeader ? <th className="w-44 px-2 py-2 font-medium">{rules.tagHeader}</th> : null}
                <th className="w-24 px-2 py-2 text-right font-medium">Em uso</th>
                {rules.toggle ? <th className="w-28 px-2 py-2 font-medium">Situação</th> : null}
                <th className="w-12 py-2 pr-3"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <SortableContext items={order.map((v) => v.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {order.map((v) => (
                  <Row
                    key={v.id}
                    value={v}
                    showTag={!!rules.tagHeader}
                    canReorder={rules.reorder}
                    canToggle={rules.toggle}
                    onRename={(label) => rename(v.id, label)}
                    onToggle={() => run(() => setListValueActive(v.id, !v.active), v.active ? `"${v.label}" desativado. Some dos formulários e continua nos registros antigos.` : `"${v.label}" ativo de novo.`)}
                    onDelete={() => run(() => deleteListValue(v.id), `"${v.label}" excluído.`)}
                  />
                ))}
                {!order.length ? (
                  <tr>
                    <td colSpan={6} className="border-t border-line-soft px-4 py-8 text-center text-[13px] text-fg-3">
                      Lista vazia. Adicione o primeiro valor abaixo.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </SortableContext>
          </table>
        </div>
      </DndContext>

      {rules.add ? <AddRow placeholder={list.kind === 'tipo_tarefa' ? 'Novo tipo de tarefa' : `Novo valor em ${list.name}`} onAdd={add} /> : null}
    </section>
  );
}

function Row({
  value,
  showTag,
  canReorder,
  canToggle,
  onRename,
  onToggle,
  onDelete,
}: {
  value: ListValue;
  showTag: boolean;
  canReorder: boolean;
  canToggle: boolean;
  onRename: (label: string) => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: value.id, disabled: !canReorder });
  const input = useRef<HTMLInputElement>(null);
  const commit = () => {
    const el = input.current;
    if (!el) return;
    const next = el.value.trim();
    if (!next) el.value = value.label;
    else if (next !== value.label) onRename(next);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      e.currentTarget.value = value.label;
      e.currentTarget.blur();
    }
  };
  const cell = 'border-t border-line-soft';
  const menu = canToggle
    ? [
        { label: value.active ? 'Desativar' : 'Reativar', onSelect: onToggle },
        ...(value.used === 0 ? [{ label: 'Excluir', danger: true, onSelect: onDelete }] : []),
      ]
    : [];

  return (
    <tr
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(0, ${Math.round(transform.y)}px, 0)` : undefined, transition }}
      className={cx('group bg-surface hover:bg-hover', isDragging && 'relative z-10 shadow-pop', !value.active && 'text-fg-3')}
    >
      <td className={cx(cell, 'pl-2')}>
        {canReorder ? (
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Mover ${value.label}`}
            className="grid size-7 cursor-grab touch-none place-items-center rounded-[7px] text-fg-4 hover:bg-fill hover:text-fg-2 active:cursor-grabbing"
          >
            <Icon name="alca" className="size-4" />
          </button>
        ) : null}
      </td>
      <td className={cx(cell, 'py-1 pr-2')}>
        <input
          ref={input}
          aria-label={`Renomear ${value.label}`}
          defaultValue={value.label}
          key={value.label}
          onBlur={commit}
          onKeyDown={onKey}
          className={cx('h-8 w-full rounded-[7px] bg-transparent px-2 text-[13px] hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600 focus:outline-none', value.active ? 'font-medium text-fg' : 'text-fg-3 line-through decoration-fg-4')}
        />
      </td>
      {showTag ? <td className={cx(cell, 'px-2')}>{value.tag ? <Badge tone={value.tag.tone}>{value.tag.text}</Badge> : null}</td> : null}
      <td className={cx(cell, 'px-2 text-right text-fg-3 tabular-nums')}>{value.used || '—'}</td>
      {canToggle ? (
        <td className={cx(cell, 'px-2')}>
          <button type="button" onClick={onToggle} title={value.active ? 'Clique para desativar' : 'Clique para reativar'} className="cursor-pointer">
            {value.active ? <Badge tone="green" dot>Ativo</Badge> : <Badge>Inativo</Badge>}
          </button>
        </td>
      ) : null}
      <td className={cx(cell, 'pr-2 text-right')}>{menu.length ? <MoreMenu label={`Mais ações de ${value.label}`} items={menu} /> : null}</td>
    </tr>
  );
}

function AddRow({ placeholder, onAdd }: { placeholder: string; onAdd: (label: string) => void }) {
  const [text, setText] = useState('');
  const submit = () => {
    const label = text.trim();
    if (!label) return;
    onAdd(label);
    setText('');
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="flex items-center gap-2 border-t border-line-soft bg-sunken/60 px-3 py-2.5"
    >
      <span className="grid size-7 place-items-center text-fg-4"><Icon name="mais" className="size-4" /></span>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        className="h-8 min-w-0 flex-1 rounded-[7px] bg-transparent px-2 text-[13px] placeholder:text-fg-4 hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600 focus:outline-none"
      />
      <Button type="submit" size="sm" variant="secondary" disabled={!text.trim()}>
        Adicionar
      </Button>
    </form>
  );
}

/* ---------------------------------------------------------------------------
   Criar e renomear lista
   ------------------------------------------------------------------------ */

function ListForm({ initial, submitLabel, onSubmit, onCancel }: { initial: { name: string; description: string }; submitLabel: string; onSubmit: (name: string, description: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description);
  const control = 'h-9 w-full rounded-ctl bg-sunken px-3 text-[13px] text-fg ring-1 ring-line ring-inset placeholder:text-fg-4 focus:ring-brand-600 focus:outline-none';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSubmit(name.trim(), description.trim());
      }}
      className="grid gap-3"
    >
      <label className="grid gap-1 text-[12px] text-fg-3">
        Nome da lista
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Canais de venda" className={control} />
      </label>
      <label className="grid gap-1 text-[12px] text-fg-3">
        Para que serve (opcional)
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Canal pelo qual o lead chegou" className={control} />
      </label>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!name.trim()}>
          {submitLabel}
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function NewList({ onCreate, onCancel }: { onCreate: (name: string, description: string) => void; onCancel: () => void }) {
  return (
    <section className="grid gap-4 rounded-card bg-surface p-5 shadow-surface md:p-6">
      <div>
        <h3 className="text-[15px] font-semibold tracking-[-0.01em]">Nova lista</h3>
        <p className="text-[13px] text-fg-3">A lista nasce vazia. Depois de criar, adicione os valores na tabela.</p>
      </div>
      <ListForm initial={{ name: '', description: '' }} submitLabel="Criar lista" onSubmit={onCreate} onCancel={onCancel} />
    </section>
  );
}
