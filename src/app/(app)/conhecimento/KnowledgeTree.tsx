'use client';

import Link from 'next/link';
import { useState } from 'react';

import { Icon, type IconName } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { cx } from '@/components/ui';
import { isClientPage, kindIcon, type Area, type KnowledgeRow } from '@/lib/knowledge';

type MenuItems = Array<{ label: string; onSelect: () => void; danger?: boolean }>;

/**
 * A árvore do Conhecimento, como no Notion e no Outline: áreas que abrem e mostram as páginas
 * e subpáginas. Fica ao lado da lista e ao lado de cada página, para navegar sem voltar.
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
      hint={a.kind === 'pessoal' ? 'só você vê' : undefined}
      count={live.filter((r) => r.areaId === a.id).length}
      current={isView(a.id)}
      expanded={kids.has(`a${a.id}`) ? open.has(`a${a.id}`) : undefined}
      onToggle={() => toggle(`a${a.id}`)}
      menu={areaMenu?.(a, i, list)}
    >
      {open.has(`a${a.id}`) ? pagesOf(`a${a.id}`, 1) : null}
    </Row>
  );

  return (
    <nav aria-label="Áreas do Conhecimento" className="hidden max-h-[calc(100dvh-120px)] content-start grid-cols-[minmax(0,1fr)] gap-4 overflow-y-auto md:sticky md:top-4 md:grid">
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
        <Row depth={0} href="/conhecimento" icon="livro" label="Todas as páginas" count={live.length} current={isView('todas')} />
      </ul>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1">
        <div className="flex items-center justify-between px-2.5">
          <h2 className="caps">Áreas</h2>
          {onNewArea ? (
            <button type="button" onClick={onNewArea} aria-label="Nova área" title="Nova área" className="grid size-6 cursor-pointer place-items-center rounded-[7px] text-fg-3 hover:bg-fill hover:text-fg">
              <Icon name="mais" className="size-3.5" />
            </button>
          ) : null}
        </div>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-px">
          {shared.map((a, i) => areaRow(a, i, shared))}
          {personal.map((a, i) => areaRow(a, i, personal))}
        </ul>
      </div>
      {clients || archived ? (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-px border-t border-line-soft pt-3">
          {clients ? <Row depth={0} href="/conhecimento?area=clientes" icon="empresa" label="Presas a clientes" count={clients} current={isView('clientes')} /> : null}
          {archived ? <Row depth={0} href="/conhecimento?area=arquivadas" icon="caixa" label="Arquivadas" count={archived} current={isView('arquivadas')} /> : null}
        </ul>
      ) : null}
    </nav>
  );
}

function Row({
  depth,
  href,
  icon,
  label,
  hint,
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
  hint?: string;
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
      <div className={cx('group/blk relative flex h-8 items-center rounded-ctl text-[13.5px] transition-colors hover:bg-fill-soft', current ? 'bg-fill font-medium text-fg' : 'text-fg-2')} style={{ paddingLeft: depth * 14 }}>
        {expanded === undefined ? (
          <span className="w-6 shrink-0" />
        ) : (
          <button type="button" onClick={onToggle} aria-label={expanded ? `Fechar ${label}` : `Abrir ${label}`} aria-expanded={expanded} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-[6px] text-fg-4 hover:bg-fill hover:text-fg">
            <Icon name="chevron" className={cx('size-3 transition-transform', expanded && 'rotate-90')} />
          </button>
        )}
        <Link href={href} aria-current={current ? 'page' : undefined} className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2">
          <Icon name={icon} className={cx('size-4 shrink-0', current ? 'text-accent-mark' : 'text-fg-3')} />
          <span className="min-w-0 flex-1 truncate">
            {label}
            {hint ? <span className="ml-1.5 text-[11.5px] font-normal text-fg-4">{hint}</span> : null}
          </span>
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
