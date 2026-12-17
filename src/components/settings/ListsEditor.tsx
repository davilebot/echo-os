'use client';

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type KeyboardEvent } from 'react';

import {
  addListValue,
  addTaskType,
  adoptTitle,
  createList,
  deleteList,
  deleteListValue,
  mergeListValues,
  renameFixedValue,
  renameListValue,
  reorderFixedValues,
  reorderListValues,
  setListValueActive,
  updateList,
  updateListStructure,
  updateListValue,
  type FixedList,
} from '@/app/(app)/list-actions';
import { cx } from '@/components/cx';
import { Icon } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { useToast } from '@/components/toast';
import { Sheet } from '@/components/sheet';
import { Badge, Button, Input, Select, Textarea, type BadgeTone } from '@/components/ui';
import type { ListField, ListTarget } from '@/db/schema';
import { LIST_GROUPS, SYSTEM_LISTS, type ListGroup } from '@/lib/lists';

export type ListValue = {
  id: number;
  label: string;
  active: boolean;
  used: number;
  /** Coluna extra, só nas listas de tarefa: o comportamento que o sistema dá ao valor. */
  tag?: { text: string; tone: BadgeTone };
  description?: string | null;
  aliases?: string[];
  parentId?: number | null;
  attrs?: Record<string, string | number>;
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
  nested?: boolean;
  fields?: ListField[];
  appliesTo?: ListTarget | null;
  values: ListValue[];
};

/** Nome de cada valor de todas as listas, para mostrar e escolher campos do tipo lista. */
type Catalog = Record<string, Array<{ id: number; label: string; active: boolean }>>;

export type LooseTitle = { title: string; n: number };

const TARGET_LABEL: Record<ListTarget, string> = { empresa: 'Ficha do cliente', contato: 'Pessoas do cliente' };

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
export function ListsEditor({ lists, catalog, looseTitles }: { lists: EditableList[]; catalog: Catalog; looseTitles: LooseTitle[] }) {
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

  const rank = (key: string) => { const i = SYSTEM_LISTS.findIndex((l) => l.key === key); return i < 0 ? SYSTEM_LISTS.length : i; };
  const grouped = LIST_GROUPS.map((g) => ({ ...g, lists: lists.filter((l) => l.group === g.key).sort((a, b) => rank(a.key) - rank(b.key)) })).filter((g) => g.lists.length || g.key === 'livres');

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
        <ListTable key={current.key} list={current} lists={lists} catalog={catalog} looseTitles={current.key === 'cargo' ? looseTitles : []} run={run} />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Uma lista em tabela
   ------------------------------------------------------------------------ */

function ListTable({ list, lists, catalog, looseTitles, run }: { list: EditableList; lists: EditableList[]; catalog: Catalog; looseTitles: LooseTitle[]; run: (action: () => Promise<Result>, message?: string) => void }) {
  const [order, setOrder] = useState(list.values);
  const [editing, setEditing] = useState(false);
  const [sheet, setSheet] = useState<null | { kind: 'detalhes' | 'mesclar'; value: ListValue } | { kind: 'estrutura' }>(null);
  useEffect(() => setOrder(list.values), [list.values]);

  const rules = RULES[list.kind];
  const inactive = order.filter((v) => !v.active).length;
  const fields = list.fields ?? [];
  const byId = new Map(order.map((v) => [v.id, v]));
  // Lista com valores dentro de outros: cada filho logo abaixo do pai, com recuo.
  const depth = (v: ListValue) => {
    let n = 0;
    for (let at = v.parentId; at && n < 5; at = byId.get(at)?.parentId) n++;
    return n;
  };
  const shown = list.nested ? treeOrder(order) : order;

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const next = arrayMove(shown, shown.findIndex((v) => v.id === active.id), shown.findIndex((v) => v.id === over.id));
    setOrder(next);
    const ids = next.map((v) => v.id);
    run(() => (list.kind === 'taxonomia' ? reorderListValues(list.key, ids) : reorderFixedValues(list.kind as 'status' | 'prioridade', ids)));
  };

  const rename = (id: number, label: string) => run(() => (list.kind === 'taxonomia' ? renameListValue(id, label) : renameFixedValue(list.kind as FixedList, id, label)));
  const add = (label: string) => run(() => (list.kind === 'taxonomia' ? addListValue(list.key, label) : addTaskType(label)));
  const structure = [list.nested ? 'Valores podem ficar dentro de outros' : null, fields.length ? `Campos: ${fields.map((f) => f.label).join(', ')}` : null, list.appliesTo ? `Aparece em ${TARGET_LABEL[list.appliesTo]}` : null].filter(Boolean);
  const unused = list.kind === 'taxonomia' && !list.system && !list.appliesTo && !lists.some((l) => l.fields?.some((f) => f.list === list.key));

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
                <span className="ml-auto flex items-center gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setSheet({ kind: 'estrutura' })}>
                    Campos e estrutura
                  </Button>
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
            {structure.length ? <p className="text-[12.5px] text-fg-3">{structure.join(' · ')}</p> : null}
            {unused ? (
              <p className="text-[12.5px] text-warn">
                Esta lista ainda não aparece em nenhum formulário.{' '}
                <button type="button" onClick={() => setSheet({ kind: 'estrutura' })} className="cursor-pointer font-medium underline underline-offset-2">
                  Escolher onde ela aparece
                </button>
              </p>
            ) : null}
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
                {fields.map((f) => <th key={f.key} className="w-36 px-2 py-2 font-medium">{f.label}</th>)}
                <th className="w-24 px-2 py-2 text-right font-medium">Em uso</th>
                {rules.toggle ? <th className="w-28 px-2 py-2 font-medium">Situação</th> : null}
                <th className="w-12 py-2 pr-3"><span className="sr-only">Ações</span></th>
              </tr>
            </thead>
            <SortableContext items={shown.map((v) => v.id)} strategy={verticalListSortingStrategy}>
              <tbody>
                {shown.map((v) => (
                  <Row
                    key={v.id}
                    value={v}
                    depth={list.nested ? depth(v) : 0}
                    showTag={!!rules.tagHeader}
                    cells={fields.map((f) => ({ field: f, value: v.attrs?.[f.key] ?? '', options: f.type === 'lista' ? (catalog[f.list ?? ''] ?? []).filter((o) => o.active || o.id === Number(v.attrs?.[f.key])) : [] }))}
                    onAttr={(key, next) => run(() => updateListValue(v.id, { description: v.description ?? '', aliases: v.aliases ?? [], parentId: v.parentId ?? null, attrs: { ...v.attrs, [key]: next } }))}
                    canReorder={rules.reorder}
                    canToggle={rules.toggle}
                    onRename={(label) => rename(v.id, label)}
                    onDetails={list.kind === 'taxonomia' ? () => setSheet({ kind: 'detalhes', value: v }) : undefined}
                    onMerge={list.kind === 'taxonomia' && order.length > 1 ? () => setSheet({ kind: 'mesclar', value: v }) : undefined}
                    onToggle={() => run(() => setListValueActive(v.id, !v.active), v.active ? `"${v.label}" desativado. Some dos formulários e continua nos registros antigos.` : `"${v.label}" ativo de novo.`)}
                    onDelete={() => run(() => deleteListValue(v.id), `"${v.label}" excluído.`)}
                  />
                ))}
                {!order.length ? (
                  <tr>
                    <td colSpan={6 + fields.length} className="border-t border-line-soft px-4 py-8 text-center text-[13px] text-fg-3">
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

      {looseTitles.length ? <LooseTitles titles={looseTitles} cargos={list.values.filter((v) => v.active)} run={run} /> : null}

      {sheet?.kind === 'detalhes' ? <ValueSheet list={list} value={sheet.value} catalog={catalog} run={run} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'mesclar' ? <MergeSheet list={list} value={sheet.value} run={run} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === 'estrutura' ? <StructureSheet list={list} lists={lists} run={run} onClose={() => setSheet(null)} /> : null}
    </section>
  );
}

/** Pais antes dos filhos, cada grupo na ordem salva. Filho de pai que sumiu vira raiz. */
function treeOrder(values: ListValue[]) {
  const ids = new Set(values.map((v) => v.id));
  const out: ListValue[] = [];
  const visit = (parent: number | null, level: number) => {
    if (level > 5) return;
    for (const v of values.filter((x) => (x.parentId && ids.has(x.parentId) ? x.parentId : null) === parent)) {
      out.push(v);
      visit(v.id, level + 1);
    }
  };
  visit(null, 0);
  return out.length === values.length ? out : values;
}

function Row({
  value,
  depth,
  showTag,
  cells,
  onAttr,
  canReorder,
  canToggle,
  onRename,
  onDetails,
  onMerge,
  onToggle,
  onDelete,
}: {
  value: ListValue;
  depth: number;
  showTag: boolean;
  cells: Array<{ field: ListField; value: string | number; options: Catalog[string] }>;
  onAttr: (key: string, value: string | number) => void;
  canReorder: boolean;
  canToggle: boolean;
  onRename: (label: string) => void;
  onDetails?: () => void;
  onMerge?: () => void;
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
  const menu = [
    ...(onDetails ? [{ label: 'Detalhes e apelidos', onSelect: onDetails }] : []),
    ...(onMerge ? [{ label: 'Mesclar com outro valor', onSelect: onMerge }] : []),
    ...(canToggle ? [{ label: value.active ? 'Desativar' : 'Reativar', onSelect: onToggle }] : []),
    ...(canToggle && value.used === 0 ? [{ label: 'Excluir', danger: true, onSelect: onDelete }] : []),
  ];
  // Apelido igual à descrição (ex.: SP com "São Paulo") não precisa aparecer duas vezes.
  const aliases = (value.aliases ?? []).filter((x) => x !== value.description);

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
      <td className={cx(cell, 'py-1 pr-2')} style={depth ? { paddingLeft: depth * 20 } : undefined}>
        <span className="flex items-center gap-1">
          {depth ? <span aria-hidden className="text-fg-4">›</span> : null}
          <input
            ref={input}
            aria-label={`Renomear ${value.label}`}
            defaultValue={value.label}
            key={value.label}
            onBlur={commit}
            onKeyDown={onKey}
            className={cx('h-8 w-full min-w-0 rounded-[7px] bg-transparent px-2 text-[13px] hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600 focus:outline-none', value.active ? 'font-medium text-fg' : 'text-fg-3 line-through decoration-fg-4')}
          />
        </span>
        {aliases.length || value.description ? (
          <button type="button" onClick={onDetails} className="block w-full cursor-pointer truncate px-2 pb-1 text-left text-[12px] text-fg-4 hover:text-fg-3" style={depth ? { paddingLeft: 20 } : undefined}>
            {[value.description, aliases.length ? `também ${aliases.join(', ')}` : null].filter(Boolean).join(' · ')}
          </button>
        ) : null}
      </td>
      {showTag ? <td className={cx(cell, 'px-2')}>{value.tag ? <Badge tone={value.tag.tone}>{value.tag.text}</Badge> : null}</td> : null}
      {cells.map(({ field, value: current, options }) => (
        <td key={field.key} className={cx(cell, 'px-1')}>
          {field.type === 'lista' ? (
            <select
              aria-label={`${field.label} de ${value.label}`}
              value={String(current)}
              onChange={(e) => onAttr(field.key, e.target.value)}
              className={cx('h-8 w-full cursor-pointer appearance-none rounded-[7px] bg-transparent px-1.5 text-[13px] hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600 focus:outline-none', current === '' ? 'text-fg-4' : 'text-fg-2')}
            >
              <option value="">Escolher</option>
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          ) : (
            <input
              aria-label={`${field.label} de ${value.label}`}
              defaultValue={String(current)}
              key={String(current)}
              inputMode={field.type === 'numero' ? 'decimal' : undefined}
              placeholder="Preencher"
              onBlur={(e) => e.target.value.trim() !== String(current) && onAttr(field.key, e.target.value.trim())}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              className="h-8 w-full rounded-[7px] bg-transparent px-1.5 text-[13px] text-fg-2 placeholder:text-fg-4 hover:bg-fill-soft focus:bg-surface focus:ring-1 focus:ring-brand-600 focus:outline-none"
            />
          )}
        </td>
      ))}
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

/* ---------------------------------------------------------------------------
   Detalhes de um valor, mesclar e estrutura da lista
   ------------------------------------------------------------------------ */

const sheetLabel = 'grid gap-1.5 text-[12.5px] text-fg-3';

function ValueSheet({ list, value, catalog, run, onClose }: { list: EditableList; value: ListValue; catalog: Catalog; run: (action: () => Promise<Result>, message?: string) => void; onClose: () => void }) {
  const fields = list.fields ?? [];
  // Pai não pode ser o próprio valor nem algo dentro dele.
  const inside = new Set([value.id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const v of list.values) if (v.parentId && inside.has(v.parentId) && !inside.has(v.id)) inside.add(v.id), (grew = true);
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title={value.label}
      description={`Valor da lista ${list.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" form="valor-detalhes">Salvar</Button>
        </>
      }
    >
      <form
        id="valor-detalhes"
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          const attrs = Object.fromEntries(fields.map((f) => [f.key, String(form.get(`campo.${f.key}`) ?? '')]));
          onClose();
          run(
            () =>
              updateListValue(value.id, {
                description: String(form.get('description') ?? ''),
                aliases: String(form.get('aliases') ?? '').split(/[,\n;]/),
                parentId: Number(form.get('parentId')) || null,
                attrs,
              }),
            `"${value.label}" salvo.`,
          );
        }}
      >
        <label className={sheetLabel}>
          O que é
          <Input name="description" defaultValue={value.description ?? ''} placeholder="Opcional. Ajuda a escolher o valor certo" data-autofocus />
        </label>
        <label className={sheetLabel}>
          Apelidos
          <Textarea name="aliases" rows={2} defaultValue={(value.aliases ?? []).join(', ')} placeholder="Outras grafias, separadas por vírgula. Ex.: Dir. Comercial, Diretor de vendas" />
          <span className="text-[12px] text-fg-4">Quem digitar um apelido no ICP ou numa importação cai neste valor.</span>
        </label>
        {list.nested ? (
          <label className={sheetLabel}>
            Fica dentro de
            <Select name="parentId" defaultValue={value.parentId ?? ''}>
              <option value="">Nenhum, é um valor principal</option>
              {list.values.filter((v) => !inside.has(v.id)).map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
            </Select>
          </label>
        ) : null}
        {fields.map((f) => (
          <label key={f.key} className={sheetLabel}>
            {f.label}
            {f.type === 'lista' ? (
              <Select name={`campo.${f.key}`} defaultValue={value.attrs?.[f.key] ?? ''}>
                <option value="">Sem valor</option>
                {(catalog[f.list ?? ''] ?? []).filter((o) => o.active || o.id === Number(value.attrs?.[f.key])).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </Select>
            ) : (
              <Input name={`campo.${f.key}`} inputMode={f.type === 'numero' ? 'decimal' : undefined} defaultValue={value.attrs?.[f.key] ?? ''} />
            )}
          </label>
        ))}
      </form>
    </Sheet>
  );
}

function MergeSheet({ list, value, run, onClose }: { list: EditableList; value: ListValue; run: (action: () => Promise<Result>, message?: string) => void; onClose: () => void }) {
  const others = list.values.filter((v) => v.id !== value.id);
  const [into, setInto] = useState<number>(others.find((v) => v.active)?.id ?? others[0]?.id ?? 0);
  const target = others.find((v) => v.id === into);
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Mesclar "${value.label}"`}
      description="Tudo que usa este valor passa a usar o outro. O nome antigo vira apelido e este valor some da lista."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            disabled={!target}
            onClick={() => {
              onClose();
              run(() => mergeListValues(value.id, into), `"${value.label}" agora é "${target?.label}".`);
            }}
          >
            Mesclar
          </Button>
        </>
      }
    >
      <label className={sheetLabel}>
        Juntar com
        <Select value={into} onChange={(e) => setInto(Number(e.target.value))} data-autofocus>
          {others.map((v) => <option key={v.id} value={v.id}>{v.label}{v.active ? '' : ' (inativo)'}</option>)}
        </Select>
      </label>
      {value.used ? <p className="text-[13px] text-fg-2">{value.used} {value.used === 1 ? 'registro passa' : 'registros passam'} para "{target?.label}".</p> : <p className="text-[13px] text-fg-3">Nenhum registro usa "{value.label}" hoje.</p>}
    </Sheet>
  );
}

const FIELD_TYPES: Array<[ListField['type'], string]> = [['texto', 'Texto'], ['numero', 'Número'], ['lista', 'Escolha de outra lista']];

function StructureSheet({ list, lists, run, onClose }: { list: EditableList; lists: EditableList[]; run: (action: () => Promise<Result>, message?: string) => void; onClose: () => void }) {
  const [nested, setNested] = useState(!!list.nested);
  const [appliesTo, setAppliesTo] = useState<ListTarget | ''>(list.appliesTo ?? '');
  const [fields, setFields] = useState<Array<ListField & { tmp: number }>>((list.fields ?? []).map((f, tmp) => ({ ...f, tmp })));
  const sources = lists.filter((l) => l.kind === 'taxonomia' && l.key !== list.key);
  const parented = list.values.some((v) => v.parentId);
  const set = (tmp: number, patch: Partial<ListField>) => setFields((all) => all.map((f) => (f.tmp === tmp ? { ...f, ...patch } : f)));
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Campos e estrutura de ${list.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button
            onClick={() => {
              onClose();
              run(() => updateListStructure(list.key, { nested, appliesTo: appliesTo || null, fields: fields.map(({ tmp: _, ...f }) => f) }), 'Estrutura da lista salva.');
            }}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className="grid gap-5">
        {!list.system ? (
          <label className={sheetLabel}>
            Onde a lista aparece
            <Select value={appliesTo} onChange={(e) => setAppliesTo(e.target.value as ListTarget | '')}>
              <option value="">Só aqui em Ajustes, por enquanto</option>
              <option value="empresa">Na ficha do cliente, como um campo</option>
              <option value="contato">Nas pessoas do cliente, como um campo</option>
            </Select>
          </label>
        ) : null}

        <label className="flex items-start gap-3 text-[13px]">
          <input type="checkbox" checked={nested} onChange={(e) => setNested(e.target.checked)} className="mt-0.5 size-4 accent-[var(--accent)]" />
          <span>
            <b className="block font-medium">Valores dentro de outros</b>
            <span className="text-fg-3">Ex.: Sul com PR, SC e RS dentro; Indústria com Metalurgia dentro.</span>
            {!nested && parented ? <span className="mt-1 block text-warn">Ao salvar, todos os valores voltam a ser principais.</span> : null}
          </span>
        </label>

        <div className="grid gap-2">
          <p className="text-[13px] font-medium">Campos de cada valor</p>
          <p className="text-[12.5px] text-fg-3">Informação a mais que cada valor guarda. Ex.: cada Cargo tem uma Área e uma Senioridade.</p>
          {fields.map((f) => (
            <div key={f.tmp} className="grid grid-cols-[minmax(0,1fr)_150px_32px] items-center gap-2">
              <Input aria-label="Nome do campo" value={f.label} onChange={(e) => set(f.tmp, { label: e.target.value })} placeholder="Nome do campo" />
              <Select aria-label="Tipo do campo" value={f.type === 'lista' ? `lista:${f.list ?? ''}` : f.type} onChange={(e) => (e.target.value.startsWith('lista:') ? set(f.tmp, { type: 'lista', list: e.target.value.slice(6) }) : set(f.tmp, { type: e.target.value as ListField['type'], list: undefined }))}>
                {FIELD_TYPES.filter(([t]) => t !== 'lista').map(([t, label]) => <option key={t} value={t}>{label}</option>)}
                <optgroup label="Escolha de outra lista">
                  {sources.map((l) => <option key={l.key} value={`lista:${l.key}`}>{l.name}</option>)}
                </optgroup>
              </Select>
              <button type="button" aria-label={`Tirar ${f.label || 'campo'}`} onClick={() => setFields((all) => all.filter((x) => x.tmp !== f.tmp))} className="grid size-8 cursor-pointer place-items-center rounded-full text-fg-3 hover:bg-hover hover:text-fg">
                <Icon name="fechar" className="size-4" />
              </button>
            </div>
          ))}
          <div>
            <Button size="sm" variant="secondary" onClick={() => setFields((all) => [...all, { key: '', label: '', type: 'texto', tmp: Date.now() }])}>
              Adicionar campo
            </Button>
          </div>
        </div>
      </div>
    </Sheet>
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

/** Cargos que as pessoas escreveram e não casam com a lista. Um clique vira valor novo ou apelido. */
function LooseTitles({ titles, cargos, run }: { titles: LooseTitle[]; cargos: ListValue[]; run: (action: () => Promise<Result>, message?: string) => void }) {
  return (
    <div className="grid gap-2 border-t border-line-soft px-5 py-4 md:px-6">
      <div>
        <p className="text-[13px] font-medium">Escritos nos contatos e fora da lista</p>
        <p className="text-[12.5px] text-fg-3">Adicione como cargo novo ou diga de qual cargo é outra grafia. Os contatos se ligam na hora.</p>
      </div>
      <ul className="grid gap-1">
        {titles.map((t) => (
          <li key={t.title} className="flex flex-wrap items-center gap-2 py-1 text-[13px]">
            <span className="min-w-0 flex-1 truncate">
              {t.title} <span className="text-fg-4 tabular-nums">· {t.n} {t.n === 1 ? 'pessoa' : 'pessoas'}</span>
            </span>
            <Button size="sm" variant="secondary" onClick={() => run(() => adoptTitle(t.title, null), `"${t.title}" entrou em Cargos.`)}>
              Adicionar
            </Button>
<span className="w-52 shrink-0">
            <Select
              aria-label={`${t.title} é outra grafia de`}
              value=""
              onChange={(e) => {
                const into = cargos.find((c) => c.id === Number(e.target.value));
                if (into) run(() => adoptTitle(t.title, into.id), `"${t.title}" agora é apelido de "${into.label}".`);
              }}
              className="h-8 text-[12.5px]"
            >
              <option value="">É outra grafia de…</option>
              {cargos.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </Select>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
