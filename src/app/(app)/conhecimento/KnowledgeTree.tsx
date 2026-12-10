'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon, type IconName } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { KNOWLEDGE_SLOT } from '@/components/shell/Sidebar';
import { cx } from '@/components/ui';
import { isClientPage, kindIcon, type Area, type KnowledgeRow } from '@/lib/knowledge';

type MenuItems = Array<{ label: string; onSelect: () => void; danger?: boolean }>;

/**
 * A árvore do Conhecimento, como no Notion e no Outline: áreas que abrem e mostram as páginas
 * e subpáginas. Não é uma segunda barra: entra na barra lateral do app, embaixo de "Conhecimento".
 */
export function KnowledgeTree({
  areas,
  rows,
  active,
  areaMenu,
  onNewArea,
}: {
  areas: Area[];
  rows: KnowledgeRow[];
  /** O que está aberto: a lista toda, uma área, as de clientes, as arquivadas ou uma página. */
  active: { view: 'todas' | 'clientes' | 'arquivadas' | number } | { pageId: number };
  areaMenu?: (area: Area, index: number, shared: Area[]) => MenuItems | undefined;
  onNewArea?: () => void;
}) {
  const live = rows.filter((r) => !r.archived && !isClientPage(r));
  const ids = new Set(live.map((r) => r.id));
  const kids = new Map<number | string, KnowledgeRow[]>();
  for (const r of live) {
    // Mãe arquivada ou de outra área: a página aparece no topo da própria área.
    const key = r.parentId !== null && ids.has(r.parentId) ? r.parentId : `a${r.areaId}`;
    kids.set(key, [...(kids.get(key) ?? []), r]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));

  const openPage = 'pageId' in active ? live.find((r) => r.id === active.pageId) : undefined;
  const [open, setOpen] = useState(() => {
    const keys = new Set<string>();
    if ('view' in active && typeof active.view === 'number') keys.add(`a${active.view}`);
    for (let r = openPage; r; r = r.parentId !== null ? live.find((x) => x.id === r!.parentId) : undefined) {
      keys.add(`p${r.id}`);
      keys.add(`a${r.areaId}`);
    }
    return keys;
  });
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(KNOWLEDGE_SLOT)), []);

  const isView = (v: 'todas' | 'clientes' | 'arquivadas' | number) => 'view' in active && active.view === v;
  const shared = areas.filter((a) => a.kind !== 'pessoal');
  const personal = areas.filter((a) => a.kind === 'pessoal');
  const clients = rows.filter((r) => !r.archived && isClientPage(r)).length;
  const archived = rows.filter((r) => r.archived).length;

  const pagesOf = (key: number | string, depth: number): React.ReactNode => {
    const list = kids.get(key);
    if (!list) return null;
    return (
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
        {list.map((r) => (
          <Row
            key={r.id}
            depth={depth}
            href={`/paginas/${r.id}`}
            icon={kindIcon(r.kind)}
            label={r.title}
            current={'pageId' in active && active.pageId === r.id}
            expanded={kids.has(r.id) ? open.has(`p${r.id}`) : undefined}
            onToggle={() => toggle(`p${r.id}`)}
          >
            {open.has(`p${r.id}`) ? pagesOf(r.id, depth + 1) : null}
          </Row>
        ))}
      </ul>
    );
  };

  const areaRow = (a: Area, i: number, list: Area[]) => (
    <Row
      key={a.id}
      depth={0}
      href={`/conhecimento?area=${a.id}`}
      icon={a.kind === 'pessoal' ? 'pessoas' : 'espaco'}
      label={a.kind === 'pessoal' ? 'Pessoal' : a.name}
      count={live.filter((r) => r.areaId === a.id).length}
      current={isView(a.id)}
      expanded={kids.has(`a${a.id}`) ? open.has(`a${a.id}`) : undefined}
      onToggle={() => toggle(`a${a.id}`)}
      menu={areaMenu?.(a, i, list)}
    >
      {open.has(`a${a.id}`) ? pagesOf(`a${a.id}`, 1) : null}
    </Row>
  );

  if (!slot) return null;
  return createPortal(
    <nav aria-label="Áreas do Conhecimento" className="relative mt-0.5 mb-2 ml-[21px] grid grid-cols-[minmax(0,1fr)] gap-px border-l border-line pl-1.5">
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
        {shared.map((a, i) => areaRow(a, i, shared))}
        {personal.map((a, i) => areaRow(a, i, personal))}
        {clients ? <Row depth={0} href="/conhecimento?area=clientes" icon="empresa" label="Presas a clientes" count={clients} current={isView('clientes')} /> : null}
        {archived ? <Row depth={0} href="/conhecimento?area=arquivadas" icon="caixa" label="Arquivadas" count={archived} current={isView('arquivadas')} /> : null}
      </ul>
      {onNewArea ? (
        <button type="button" onClick={onNewArea} className="flex h-7 cursor-pointer items-center gap-2 rounded-ctl pl-6 text-[12.5px] text-fg-4 hover:bg-fill-soft hover:text-fg-2">
          <Icon name="mais" className="size-3.5" />
          Nova área
        </button>
      ) : null}
    </nav>,
    slot,
  );
}

function Row({
  depth,
  href,
  icon,
  label,
  count,
  current,
  expanded,
  onToggle,
  menu,
  children,
}: {
  depth: number;
  href: string;
  icon: IconName;
  label: string;
  count?: number;
  current: boolean;
  /** undefined: nada dentro, sem seta. */
  expanded?: boolean;
  onToggle?: () => void;
  menu?: MenuItems;
  children?: React.ReactNode;
}) {
  return (
    <li>
      <div className={cx('group/blk relative flex h-7.5 items-center rounded-ctl text-[13px] transition-colors hover:bg-fill-soft', current ? 'bg-fill font-medium text-fg' : 'text-fg-2')} style={{ paddingLeft: depth * 12 }}>
        {expanded === undefined ? (
          <span className="w-5 shrink-0" />
        ) : (
          <button type="button" onClick={onToggle} aria-label={expanded ? `Fechar ${label}` : `Abrir ${label}`} aria-expanded={expanded} className="grid size-5 shrink-0 cursor-pointer place-items-center rounded-[5px] text-fg-4 hover:bg-fill hover:text-fg">
            <Icon name="chevron" className={cx('size-3 transition-transform', expanded && 'rotate-90')} />
          </button>
        )}
        <Link href={href} aria-current={current ? 'page' : undefined} className="flex h-full min-w-0 flex-1 items-center gap-1.5 pr-2">
          <Icon name={icon} className={cx('size-3.5 shrink-0', current ? 'text-accent-mark' : 'text-fg-3')} />
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {count !== undefined ? <span className={cx('text-[12px] text-fg-4 tabular-nums', menu && 'group-hover/blk:invisible group-focus-within/blk:invisible pointer-coarse:invisible')}>{count}</span> : null}
        </Link>
        {menu ? (
          <span className="absolute right-1">
            <MoreMenu quiet label={`Ações da área ${label}`} items={menu} />
          </span>
        ) : null}
      </div>
      {children}
    </li>
  );
}
