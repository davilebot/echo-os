'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { archivePage, createKnowledgePage, deletePage, duplicatePage, updatePageMeta } from '@/app/(app)/conhecimento/actions';
import { Icon } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { AreaOptions, DeletePageSheet, MoveSheet } from '@/app/(app)/conhecimento/parts';
import { useToast } from '@/components/toast';
import { Button, cx } from '@/components/ui';
import { PAGE_KINDS, PAGE_STATUS, type Area, type KnowledgeRow } from '@/lib/knowledge';

/**
 * As propriedades da página, editáveis ali mesmo: área (mover), tipo e situação.
 * Mais o menu do que é raro: duplicar, arquivar, apagar.
 */
export function PageProperties({
  page,
  areas,
  owner,
  edited,
  clientBound,
}: {
  page: { id: number; title: string; kind: string; status: string; areaId: number | null; archived: boolean };
  areas: Area[];
  owner: string | null;
  edited: string;
  /** Página presa a um cliente: a área não se aplica. */
  clientBound: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();

  const run = (action: () => Promise<{ ok: boolean; error?: string }>, done?: string, undo?: () => void) =>
    start(async () => {
      const result = await action();
      if (!result.ok) toast(result.error ?? 'Não deu certo.');
      else if (done) toast(done, undo);
      router.refresh();
    });

  return (
    <>
      {page.archived ? (
        <div className="flex flex-wrap items-center gap-3 rounded-ctl bg-sunken px-4 py-3 text-[13px] text-fg-2">
          <Icon name="caixa" className="size-4 text-fg-3" />
          <span className="flex-1">Esta página está arquivada: não aparece nas listas nem na busca.</span>
          <Button size="sm" variant="secondary" onClick={() => run(() => archivePage(page.id, false), 'Página restaurada.')}>
            Restaurar
          </Button>
        </div>
      ) : null}
      <dl className={cx('grid grid-cols-[96px_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 border-b border-line-soft pb-4 text-[13px] transition-opacity', pending && 'opacity-70')}>
        {!clientBound ? (
          <Prop label="Área">
            <Inline
              aria-label="Área"
              value={String(page.areaId ?? '')}
              onChange={(value) => run(() => updatePageMeta(page.id, { areaId: Number(value) }), 'Página movida.')}
            >
              {page.areaId === null ? <option value="">Sem área</option> : null}
              <AreaOptions areas={areas} />
            </Inline>
          </Prop>
        ) : null}
        <Prop label="Tipo">
          <Inline aria-label="Tipo" value={page.kind} onChange={(value) => run(() => updatePageMeta(page.id, { kind: value }))}>
            {Object.entries(PAGE_KINDS).map(([value, k]) => (
              <option key={value} value={value}>
                {k.label}
              </option>
            ))}
          </Inline>
        </Prop>
        <Prop label="Situação">
          <Inline aria-label="Situação" value={page.status} onChange={(value) => run(() => updatePageMeta(page.id, { status: value }))}>
            {Object.entries(PAGE_STATUS).map(([value, s]) => (
              <option key={value} value={value}>
                {s.label}
              </option>
            ))}
          </Inline>
        </Prop>
        <Prop label="Dono">
          <span className="flex h-8 items-center px-2 text-fg-2">{owner ?? 'Ninguém'}</span>
        </Prop>
        <Prop label="Editada">
          <span className="flex h-8 items-center px-2 text-fg-3">{edited}</span>
        </Prop>
      </dl>

    </>
  );
}

/** As ações do topo da página, ao lado da trilha: mover e apagar à vista, o resto no "···". */
export function PageMenu({ page, areas, rows, clientBound }: { page: { id: number; title: string; areaId: number | null; parentId: number | null; archived: boolean }; areas: Area[]; rows: KnowledgeRow[]; clientBound: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const [dialog, setDialog] = useState<'mover' | 'apagar' | null>(null);
  const archive = (value: boolean) =>
    start(async () => {
      const result = await archivePage(page.id, value);
      if (!result.ok) return toast(result.error);
      toast(value ? 'Página arquivada.' : 'Página restaurada.', value ? () => archive(false) : undefined);
      router.refresh();
    });
  return (
    <>
      {clientBound ? null : (
        <Button size="sm" variant="ghost" onClick={() => setDialog('mover')}>
          <Icon name="setas" />
          <span className="hidden sm:inline">Mover</span>
        </Button>
      )}
      <Button size="sm" variant="ghost" onClick={() => setDialog('apagar')} className="hover:text-bad">
        <Icon name="fechar" />
        <span className="hidden sm:inline">Apagar</span>
      </Button>
      <MoreMenu
        label="Mais ações da página"
        items={[
          ...(clientBound ? [] : [{ label: 'Nova subpágina', onSelect: () => start(() => createKnowledgePage({ parentId: page.id })) }]),
          { label: 'Duplicar', onSelect: () => start(() => duplicatePage(page.id)) },
          page.archived ? { label: 'Restaurar', onSelect: () => archive(false) } : { label: 'Arquivar', onSelect: () => archive(true) },
        ]}
      />
      {dialog === 'mover' ? (
        <MoveSheet
          page={page}
          areas={areas}
          rows={rows}
          onClose={() => setDialog(null)}
          onMove={(to) => {
            setDialog(null);
            start(async () => {
              const result = await updatePageMeta(page.id, to);
              toast(result.ok ? 'Página movida.' : result.error);
              router.refresh();
            });
          }}
        />
      ) : null}
      <DeletePageSheet
        open={dialog === 'apagar'}
        title={page.title}
        onClose={() => setDialog(null)}
        onConfirm={() => {
          setDialog(null);
          start(async () => {
            const result = await deletePage(page.id);
            if (!result.ok) return toast(result.error);
            toast('Página apagada.');
            router.push(page.areaId ? `/conhecimento?area=${page.areaId}` : '/conhecimento');
          });
        }}
      />
    </>
  );
}

function Prop({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-fg-3">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  );
}

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2398a0aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M8 9l4-4 4 4M8 15l4 4 4-4'/%3E%3C/svg%3E")`;

/** Um select discreto, mas com cara de clicável: propriedade à la Notion. */
function Inline({ value, onChange, children, ...props }: { value: string; onChange: (value: string) => void; children: React.ReactNode; 'aria-label': string }) {
  return (
    <select
      {...props}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-full cursor-pointer appearance-none rounded-[8px] bg-fill-soft pr-7 pl-2.5 ring-1 ring-line-soft hover:ring-line text-[13px] text-fg outline-none hover:bg-fill focus-visible:ring-2 focus-visible:ring-accent-mark/40"
      style={{ backgroundImage: CHEVRON, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 8px center', backgroundSize: '11px' }}
    >
      {children}
    </select>
  );
}
