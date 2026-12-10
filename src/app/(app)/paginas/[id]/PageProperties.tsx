'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import { archivePage, createKnowledgePage, deletePage, duplicatePage, updatePageMeta } from '@/app/(app)/conhecimento/actions';
import { Icon } from '@/components/icons';
import { MoreMenu } from '@/components/more-menu';
import { AreaOptions, DeletePageSheet, MoveSheet } from '@/app/(app)/conhecimento/parts';
import { useToast } from '@/components/toast';
import { PublishButton } from './PageActions';
import { Button, cx } from '@/components/ui';
import { PAGE_KINDS, PAGE_STATUS, type Area, type KnowledgeRow } from '@/lib/knowledge';

const DOT: Record<string, string> = { gray: 'bg-fg-4', amber: 'bg-warn', green: 'bg-ok', red: 'bg-bad' };

/**
 * As propriedades numa linha só, embaixo do título, como no Notion: rótulo apagado e o valor
 * clicável ali mesmo. Mudar a área move a página (e as subpáginas) para lá.
 */
export function PageProperties({
  page,
  areas,
  owner,
  edited,
  version,
  clientBound,
}: {
  page: { id: number; title: string; kind: string; status: string; areaId: number | null; archived: boolean };
  areas: Area[];
  owner: string | null;
  edited: string;
  /** "Versão 2 publicada há 3 d" ou "Nunca publicada". */
  version: string;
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

  const tone = PAGE_STATUS[page.status as keyof typeof PAGE_STATUS]?.tone ?? 'gray';

  return (
    <div className={cx('grid gap-3 transition-opacity', pending && 'opacity-70')}>
      {page.archived ? (
        <div className="flex flex-wrap items-center gap-3 rounded-ctl bg-sunken px-4 py-3 text-[13px] text-fg-2">
          <Icon name="caixa" className="size-4 text-fg-3" />
          <span className="flex-1">Esta página está arquivada: não aparece nas listas nem na busca</span>
          <Button size="sm" variant="secondary" onClick={() => run(() => archivePage(page.id, false), 'Página restaurada')}>
            Restaurar
          </Button>
        </div>
      ) : null}
      <div className="-ml-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {!clientBound ? (
          <Prop label="Área">
            <Inline aria-label="Área" value={String(page.areaId ?? '')} onChange={(value) => run(() => updatePageMeta(page.id, { areaId: Number(value) }), 'Página movida')}>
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
        <Prop label="Situação" dot={DOT[tone]}>
          <Inline aria-label="Situação" value={page.status} onChange={(value) => run(() => updatePageMeta(page.id, { status: value }))}>
            {Object.entries(PAGE_STATUS).map(([value, st]) => (
              <option key={value} value={value}>
                {st.label}
              </option>
            ))}
          </Inline>
        </Prop>
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-fg-4">
        <span>
          {owner ?? 'Sem dono'}, editada {edited}
        </span>
        <span>{version}</span>
      </p>
    </div>
  );
}

/** As ações do topo da página, ao lado da trilha: mover, apagar e publicar à vista, o resto no "···". */
export function PageMenu({ page, areas, rows, clientBound, isSkill }: { page: { id: number; title: string; areaId: number | null; parentId: number | null; archived: boolean }; areas: Area[]; rows: KnowledgeRow[]; clientBound: boolean; isSkill: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [, start] = useTransition();
  const [dialog, setDialog] = useState<'mover' | 'apagar' | null>(null);
  const archive = (value: boolean) =>
    start(async () => {
      const result = await archivePage(page.id, value);
      if (!result.ok) return toast(result.error);
      toast(value ? 'Página arquivada' : 'Página restaurada', value ? () => archive(false) : undefined);
      router.refresh();
    });
  const download = (href: string) => () => (window.location.href = href);
  return (
    <>
      {clientBound ? null : (
        <Button size="sm" variant="ghost" onClick={() => setDialog('mover')}>
          Mover
        </Button>
      )}
      <button type="button" aria-label="Apagar página" title="Apagar página" onClick={() => setDialog('apagar')} className="grid size-8 cursor-pointer place-items-center rounded-ctl text-fg-3 transition-colors hover:bg-bad-soft hover:text-bad active:scale-[0.97]">
        <Icon name="lixeira" className="size-4" />
      </button>
      <PublishButton pageId={page.id} />
      <MoreMenu
        label="Mais ações da página"
        items={[
          ...(clientBound ? [] : [{ label: 'Nova subpágina', onSelect: () => start(() => createKnowledgePage({ parentId: page.id })) }]),
          { label: 'Duplicar', onSelect: () => start(() => duplicatePage(page.id)) },
          { label: 'Baixar em Markdown', onSelect: download(`/paginas/${page.id}/exportar`) },
          ...(isSkill ? [{ label: 'Baixar a skill (.zip)', onSelect: download(`/paginas/${page.id}/exportar?formato=zip`) }] : []),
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
              toast(result.ok ? 'Página movida' : result.error);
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
            toast('Página apagada');
            router.push(page.areaId ? `/conhecimento?area=${page.areaId}` : '/conhecimento');
          });
        }}
      />
    </>
  );
}

function Prop({ label, dot, children }: { label: string; dot?: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      <span className="pl-2 text-fg-4">{label}</span>
      {dot ? <span aria-hidden className={cx('ml-1.5 size-1.5 rounded-full', dot)} /> : null}
      {children}
    </span>
  );
}

const CHEVRON = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%2398a0aa' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M7 10l5 5 5-5'/%3E%3C/svg%3E")`;

/** Um select com cara de texto: o valor em destaque e uma seta pequena colada nele. */
function Inline({ value, onChange, children, ...props }: { value: string; onChange: (value: string) => void; children: React.ReactNode; 'aria-label': string }) {
  return (
    <select
      {...props}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-7 max-w-full cursor-pointer appearance-none rounded-[7px] bg-transparent pr-6 pl-1.5 text-[13px] font-medium text-fg-2 outline-none transition-colors hover:bg-fill-soft hover:text-fg focus-visible:ring-2 focus-visible:ring-accent-mark/40"
      // field-sizing: o select fica do tamanho do valor escolhido, com a seta colada no texto.
      style={{ fieldSizing: 'content', backgroundImage: CHEVRON, backgroundRepeat: 'no-repeat', backgroundPosition: 'right 6px center', backgroundSize: '12px' } as React.CSSProperties}
    >
      {children}
    </select>
  );
}
