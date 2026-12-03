'use client';

import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';

import { Icon } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { Sheet } from '@/components/sheet';
import { useToast } from '@/components/toast';
import { Badge, Button, EmptyState, Field, Input, PageHeader, Select, cx } from '@/components/ui';
import { relativeTime } from '@/lib/format';
import { PAGE_KINDS, PAGE_STATUS, kindIcon, kindLabel, type Area, type PageStatus } from '@/lib/knowledge';
import { archivePage, createArea, createKnowledgePage, deleteArea, deletePage, moveArea, renameArea, updatePageMeta } from './actions';

export type KnowledgeRow = {
  id: number;
  title: string;
  kind: string;
  status: string;
  areaId: number | null;
  entityType: string | null;
  entityId: number | null;
  client: string | null;
  updatedAt: string;
  owner: string | null;
  backlinks: number;
  archived: boolean;
  mine: boolean;
};

/** O que está selecionado à esquerda: todas, uma área, as presas a clientes ou as arquivadas. */
type View = 'todas' | 'clientes' | 'arquivadas' | number;

type Dialog =
  | { type: 'nova' }
  | { type: 'mover'; page: KnowledgeRow }
  | { type: 'apagar'; page: KnowledgeRow }
  | { type: 'area-nova' }
  | { type: 'area-renomear'; area: Area }
  | { type: 'area-apagar'; area: Area; count: number };

const isClient = (r: KnowledgeRow) => r.entityType === 'conta';

export function KnowledgeBrowser({ areas, rows, canManage }: { areas: Area[]; rows: KnowledgeRow[]; canManage: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [dialog, setDialog] = useState<Dialog | null>(null);

  const rawView = params.get('area') ?? 'todas';
  const view: View = rawView === 'clientes' || rawView === 'arquivadas' ? rawView : /^\d+$/.test(rawView) && areas.some((a) => a.id === Number(rawView)) ? Number(rawView) : 'todas';
  const kind = params.get('tipo') ?? '';
  const [query, setQuery] = useState(params.get('q') ?? '');

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    router.replace(`${pathname}${next.size ? `?${next}` : ''}`, { scroll: false });
  };

  const areaById = useMemo(() => new Map(areas.map((a) => [a.id, a])), [areas]);
  const live = rows.filter((r) => !r.archived);
  const counts = {
    todas: live.filter((r) => !isClient(r)).length,
    clientes: live.filter(isClient).length,
    arquivadas: rows.filter((r) => r.archived).length,
    area: (id: number) => live.filter((r) => !isClient(r) && r.areaId === id).length,
  };

  const shown = rows
    .filter((r) => {
      if (view === 'arquivadas') return r.archived;
      if (r.archived) return false;
      if (view === 'clientes') return isClient(r);
      if (isClient(r)) return false;
      return view === 'todas' || r.areaId === view;
    })
    .filter((r) => !kind || r.kind === kind)
    .filter((r) => !query.trim() || r.title.toLowerCase().includes(query.trim().toLowerCase()));

  const current = typeof view === 'number' ? areaById.get(view) : undefined;
  const viewTitle = current ? current.name : view === 'clientes' ? 'Presas a clientes' : view === 'arquivadas' ? 'Arquivadas' : 'Todas as páginas';
  const showAreaColumn = typeof view !== 'number';

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, done?: string, undo?: () => void) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error ?? 'Não deu certo.');
      else if (done) toast(done, undo);
      router.refresh();
    });

  const rowMenu = (r: KnowledgeRow) =>
    r.archived
      ? [
          { label: 'Restaurar', onSelect: () => run(() => archivePage(r.id, false), 'Página restaurada.') },
          { label: 'Apagar de vez', danger: true, onSelect: () => setDialog({ type: 'apagar', page: r }) },
        ]
      : [
          { label: 'Abrir', onSelect: () => router.push(`/paginas/${r.id}`) },
          ...(isClient(r) ? [] : [{ label: 'Mover para outra área', onSelect: () => setDialog({ type: 'mover', page: r }) }]),
          { label: 'Arquivar', onSelect: () => run(() => archivePage(r.id, true), 'Página arquivada.', () => run(() => archivePage(r.id, false))) },
          { label: 'Apagar de vez', danger: true, onSelect: () => setDialog({ type: 'apagar', page: r }) },
        ];

  const sharedAreas = areas.filter((a) => a.kind !== 'pessoal');

  return (
    <>
      <PageHeader
        title="Conhecimento"
        actions={
          <Button capsule onClick={() => setDialog({ type: 'nova' })}>
            <Icon name="mais" />
            Nova página
          </Button>
        }
      />
      <div className="mx-auto grid w-full max-w-[1180px] grid-cols-[minmax(0,1fr)] gap-6 px-5 pt-4 pb-36 md:grid-cols-[220px_minmax(0,1fr)] md:px-12">
        {/* Áreas */}
        <nav aria-label="Áreas do Conhecimento" className="hidden content-start gap-4 md:grid">
          <ul className="grid gap-0.5">
            <AreaItem label="Todas as páginas" icon="livro" count={counts.todas} active={view === 'todas'} onClick={() => setParam('area', null)} />
          </ul>
          <div className="grid gap-1">
            <div className="flex items-center justify-between px-2.5">
              <h2 className="caps">Áreas</h2>
              {canManage ? (
                <button type="button" onClick={() => setDialog({ type: 'area-nova' })} aria-label="Nova área" title="Nova área" className="grid size-6 cursor-pointer place-items-center rounded-[7px] text-fg-3 hover:bg-fill hover:text-fg">
                  <Icon name="mais" className="size-3.5" />
                </button>
              ) : null}
            </div>
            <ul className="grid gap-0.5">
              {sharedAreas.map((a, i) => (
                <AreaItem
                  key={a.id}
                  label={a.name}
                  icon="espaco"
                  count={counts.area(a.id)}
                  active={view === a.id}
                  onClick={() => setParam('area', String(a.id))}
                  menu={
                    canManage
                      ? [
                          { label: 'Renomear', onSelect: () => setDialog({ type: 'area-renomear', area: a }) },
                          ...(i > 0 ? [{ label: 'Subir', onSelect: () => run(() => moveArea(a.id, -1)) }] : []),
                          ...(i < sharedAreas.length - 1 ? [{ label: 'Descer', onSelect: () => run(() => moveArea(a.id, 1)) }] : []),
                          { label: 'Apagar área', danger: true, onSelect: () => setDialog({ type: 'area-apagar', area: a, count: rows.filter((r) => r.areaId === a.id && !isClient(r)).length }) },
                        ]
                      : undefined
                  }
                />
              ))}
              {areas
                .filter((a) => a.kind === 'pessoal')
                .map((a) => (
                  <AreaItem key={a.id} label="Pessoal" hint="só você vê" icon="pessoas" count={counts.area(a.id)} active={view === a.id} onClick={() => setParam('area', String(a.id))} />
                ))}
            </ul>
          </div>
          {counts.clientes || counts.arquivadas ? (
            <ul className="grid gap-0.5 border-t border-line-soft pt-3">
              {counts.clientes ? <AreaItem label="Presas a clientes" icon="empresa" count={counts.clientes} active={view === 'clientes'} onClick={() => setParam('area', 'clientes')} /> : null}
              {counts.arquivadas ? <AreaItem label="Arquivadas" icon="caixa" count={counts.arquivadas} active={view === 'arquivadas'} onClick={() => setParam('area', 'arquivadas')} /> : null}
            </ul>
          ) : null}
        </nav>

        {/* Páginas */}
        <section className="grid content-start gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="mr-auto hidden font-display text-[20px] font-semibold tracking-[-0.02em] md:block">{viewTitle}</h2>
            {/* No celular as áreas viram um seletor, para a tabela não ir lá para baixo. */}
            <div className="w-full md:hidden">
              <Select aria-label="Área" value={String(view)} onChange={(e) => setParam('area', e.target.value === 'todas' ? null : e.target.value)} className="h-10">
                <option value="todas">Todas as páginas ({counts.todas})</option>
                {sharedAreas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({counts.area(a.id)})
                  </option>
                ))}
                {areas.filter((a) => a.kind === 'pessoal').map((a) => (
                  <option key={a.id} value={a.id}>
                    Pessoal ({counts.area(a.id)})
                  </option>
                ))}
                {counts.clientes ? <option value="clientes">Presas a clientes ({counts.clientes})</option> : null}
                {counts.arquivadas ? <option value="arquivadas">Arquivadas ({counts.arquivadas})</option> : null}
              </Select>
            </div>
            <label className="relative min-w-0 flex-1 md:w-60 md:flex-none">
              <span className="sr-only">Buscar pelo título</span>
              <Icon name="busca" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-4" />
              <Input
                type="search"
                value={query}
                placeholder="Buscar pelo título"
                onChange={(e) => setQuery(e.target.value)}
                onBlur={() => setParam('q', query.trim() || null)}
                className="h-9 pl-9"
              />
            </label>
            <div className="w-40 shrink-0">
              <Select aria-label="Filtrar por tipo" value={kind} onChange={(e) => setParam('tipo', e.target.value || null)} className="h-9">
                <option value="">Todos os tipos</option>
                {Object.entries(PAGE_KINDS).map(([value, k]) => (
                  <option key={value} value={value}>
                    {k.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {shown.length ? (
            <div className={cx('overflow-hidden rounded-card bg-surface shadow-surface transition-opacity', pending && 'opacity-70')}>
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line-soft text-left text-[11.5px] font-medium text-fg-3">
                    <th className="py-2.5 pr-3 pl-5 font-medium">Título</th>
                    <th className="hidden px-3 font-medium sm:table-cell">Tipo</th>
                    {showAreaColumn ? <th className="hidden px-3 font-medium lg:table-cell">{view === 'clientes' ? 'Cliente' : 'Área'}</th> : null}
                    <th className="hidden px-3 font-medium md:table-cell">Situação</th>
                    <th className="hidden px-3 font-medium lg:table-cell">Dono</th>
                    <th className="px-3 text-right font-medium">Editada</th>
                    <th className="w-12" aria-label="Ações" />
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const st = PAGE_STATUS[r.status as PageStatus];
                    const area = r.areaId ? areaById.get(r.areaId) : undefined;
                    return (
                      <tr key={r.id} className="group/blk border-b border-line-soft last:border-0 hover:bg-hover">
                        <td className="py-0 pr-3 pl-5">
                          <Link href={`/paginas/${r.id}`} className="flex min-h-11 items-center gap-2.5 py-2">
                            <Icon name={kindIcon(r.kind)} className="size-4 shrink-0 text-fg-3" />
                            <span className="min-w-0">
                              <span className="block truncate font-medium text-fg">{r.title}</span>
                              {r.backlinks ? <span className="block text-[11.5px] text-fg-4">citada em {r.backlinks} {r.backlinks === 1 ? 'lugar' : 'lugares'}</span> : null}
                            </span>
                          </Link>
                        </td>
                        <td className="hidden px-3 whitespace-nowrap text-fg-2 sm:table-cell">{kindLabel(r.kind)}</td>
                        {showAreaColumn ? <td className="hidden px-3 whitespace-nowrap text-fg-2 lg:table-cell">{isClient(r) ? r.client ?? 'Cliente' : area?.name ?? 'Sem área'}</td> : null}
                        <td className="hidden px-3 md:table-cell">{st ? <Badge tone={st.tone}>{st.label}</Badge> : r.status}</td>
                        <td className="hidden px-3 whitespace-nowrap text-fg-2 lg:table-cell">{r.owner ?? 'Ninguém'}</td>
                        <td className="px-3 text-right whitespace-nowrap text-fg-3 tabular-nums">{relativeTime(r.updatedAt)}</td>
                        <td className="pr-3 text-right">
                          <MoreMenu quiet label={`Ações de ${r.title}`} items={rowMenu(r)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState
              icon="pagina"
              title={query || kind ? 'Nenhuma página com esse filtro' : view === 'arquivadas' ? 'Nada arquivado' : 'Nenhuma página aqui ainda'}
              description={query || kind ? 'Tente outro título ou outro tipo.' : view === 'clientes' ? 'As páginas criadas dentro da ficha de um cliente aparecem aqui.' : 'Crie a primeira página desta área: um processo, um playbook, uma ata.'}
              action={!query && !kind && view !== 'arquivadas' && view !== 'clientes' ? <Button variant="secondary" onClick={() => setDialog({ type: 'nova' })}>Nova página</Button> : undefined}
            />
          )}
        </section>
      </div>

      {dialog?.type === 'nova' ? <NewPageSheet areas={areas} defaultArea={typeof view === 'number' ? view : (sharedAreas[0]?.id ?? areas[0]?.id)} defaultKind={kind} onClose={() => setDialog(null)} /> : null}

      {dialog?.type === 'mover' ? (
        <MoveSheet
          page={dialog.page}
          areas={areas}
          onClose={() => setDialog(null)}
          onMove={(areaId) => {
            setDialog(null);
            run(() => updatePageMeta(dialog.page.id, { areaId }), `Movida para ${areaById.get(areaId)?.name ?? 'a área'}.`);
          }}
        />
      ) : null}

      {dialog?.type === 'apagar' ? (
        <Sheet
          open
          onClose={() => setDialog(null)}
          title="Apagar esta página de vez?"
          description={`"${dialog.page.title}" some para todo mundo e não dá para desfazer. Se for só para tirar da frente, arquive.`}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(null)}>
                Cancelar
              </Button>
              <Button
                variant="danger"
                data-autofocus
                onClick={() => {
                  const id = dialog.page.id;
                  setDialog(null);
                  run(() => deletePage(id), 'Página apagada.');
                }}
              >
                Apagar de vez
              </Button>
            </>
          }
        >
          {null}
        </Sheet>
      ) : null}

      {dialog?.type === 'area-nova' || dialog?.type === 'area-renomear' ? (
        <NameSheet
          title={dialog.type === 'area-nova' ? 'Nova área' : 'Renomear área'}
          description={dialog.type === 'area-nova' ? 'Áreas agrupam as páginas por assunto ou time, como Operação, Comercial ou Financeiro. Todo mundo da equipe vê.' : undefined}
          initial={dialog.type === 'area-renomear' ? dialog.area.name : ''}
          submit={dialog.type === 'area-nova' ? 'Criar área' : 'Salvar'}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            const d = dialog;
            setDialog(null);
            start(async () => {
              if (d.type === 'area-nova') {
                const result = await createArea(name);
                if (!result.ok) toast(result.error);
                else if (result.id) setParam('area', String(result.id));
              } else {
                const result = await renameArea(d.area.id, name);
                if (!result.ok) toast(result.error);
              }
              router.refresh();
            });
          }}
        />
      ) : null}

      {dialog?.type === 'area-apagar' ? (
        <DeleteAreaSheet
          area={dialog.area}
          count={dialog.count}
          targets={sharedAreas.filter((a) => a.id !== dialog.area.id)}
          onClose={() => setDialog(null)}
          onConfirm={(moveTo) => {
            const id = dialog.area.id;
            setDialog(null);
            if (view === id) setParam('area', null);
            run(() => deleteArea(id, moveTo), 'Área apagada.');
          }}
        />
      ) : null}
    </>
  );
}

function AreaItem({ label, hint, icon, count, active, onClick, menu }: { label: string; hint?: string; icon: 'livro' | 'espaco' | 'pessoas' | 'empresa' | 'caixa'; count: number; active: boolean; onClick: () => void; menu?: Array<{ label: string; onSelect: () => void; danger?: boolean }> }) {
  return (
    <li className="group/blk relative flex items-center">
      <button
        type="button"
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={cx('flex h-9 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-ctl px-2.5 text-left text-[13.5px] transition-colors hover:bg-fill-soft', active ? 'bg-fill font-medium text-fg [&>svg]:text-accent-mark' : 'text-fg-2')}
      >
        <Icon name={icon} className="size-4 shrink-0 text-fg-3" />
        <span className="min-w-0 flex-1 truncate">
          {label}
          {hint ? <span className="ml-1.5 text-[11.5px] font-normal text-fg-4">{hint}</span> : null}
        </span>
        <span className={cx('text-[12px] text-fg-4 tabular-nums', menu && 'group-hover/blk:invisible group-focus-within/blk:invisible pointer-coarse:invisible')}>{count}</span>
      </button>
      {menu ? (
        <span className="absolute right-1">
          <MoreMenu quiet label={`Ações da área ${label}`} items={menu} />
        </span>
      ) : null}
    </li>
  );
}

function AreaOptions({ areas }: { areas: Area[] }) {
  const shared = areas.filter((a) => a.kind !== 'pessoal');
  const mine = areas.filter((a) => a.kind === 'pessoal');
  return (
    <>
      {shared.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
      {mine.map((a) => (
        <option key={a.id} value={a.id}>
          Pessoal (só você vê)
        </option>
      ))}
    </>
  );
}

function NewPageSheet({ areas, defaultArea, defaultKind, onClose }: { areas: Area[]; defaultArea?: number; defaultKind: string; onClose: () => void }) {
  const [pending, start] = useTransition();
  const [title, setTitle] = useState('');
  const [areaId, setAreaId] = useState(String(defaultArea ?? ''));
  const [kind, setKind] = useState(defaultKind || 'documento');
  const submit = () => start(() => createKnowledgePage({ title, areaId: areaId ? Number(areaId) : undefined, kind }));
  return (
    <Sheet
      open
      onClose={onClose}
      title="Nova página"
      description="Escolha onde ela mora e o que ela é. Dá para mudar depois."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? 'Criando…' : 'Criar e abrir'}
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Field label="Título" htmlFor="np-title">
          <Input id="np-title" data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Processo de onboarding" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Área" htmlFor="np-area" hint="Pessoal só você vê.">
            <Select id="np-area" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <AreaOptions areas={areas} />
            </Select>
          </Field>
          <Field label="Tipo" htmlFor="np-kind">
            <Select id="np-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(PAGE_KINDS).map(([value, k]) => (
                <option key={value} value={value}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

function MoveSheet({ page, areas, onClose, onMove }: { page: KnowledgeRow; areas: Area[]; onClose: () => void; onMove: (areaId: number) => void }) {
  const [areaId, setAreaId] = useState(String(page.areaId ?? areas[0]?.id ?? ''));
  return (
    <Sheet
      open
      onClose={onClose}
      title="Mover para outra área"
      description={`"${page.title}"`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onMove(Number(areaId))} disabled={!areaId || Number(areaId) === page.areaId}>
            Mover
          </Button>
        </>
      }
    >
      <Field label="Área" htmlFor="mv-area">
        <Select id="mv-area" data-autofocus value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <AreaOptions areas={areas} />
        </Select>
      </Field>
    </Sheet>
  );
}

function NameSheet({ title, description, initial, submit, onClose, onSubmit }: { title: string; description?: string; initial: string; submit: string; onClose: () => void; onSubmit: (name: string) => void }) {
  const [name, setName] = useState(initial);
  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onSubmit(name)} disabled={!name.trim()}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) onSubmit(name);
        }}
      >
        <Field label="Nome" htmlFor="area-name">
          <Input id="area-name" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Comercial" />
        </Field>
      </form>
    </Sheet>
  );
}

function DeleteAreaSheet({ area, count, targets, onClose, onConfirm }: { area: Area; count: number; targets: Area[]; onClose: () => void; onConfirm: (moveTo?: number) => void }) {
  const [moveTo, setMoveTo] = useState(String(targets[0]?.id ?? ''));
  const blocked = count > 0 && !targets.length;
  return (
    <Sheet
      open
      onClose={onClose}
      title={`Apagar a área ${area.name}?`}
      description={count ? `Ela tem ${count} ${count === 1 ? 'página' : 'páginas'}. Nenhuma página é apagada: elas vão para a área que você escolher.` : 'A área está vazia.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" disabled={blocked} onClick={() => onConfirm(count ? Number(moveTo) : undefined)}>
            Apagar área
          </Button>
        </>
      }
    >
      {count ? (
        blocked ? (
          <p className="text-[13px] text-fg-3">Crie outra área antes, para as páginas terem para onde ir.</p>
        ) : (
          <Field label="Mover as páginas para" htmlFor="del-area">
            <Select id="del-area" data-autofocus value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
              {targets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
        )
      ) : null}
    </Sheet>
  );
}
