'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { createKnowledgePage } from '@/app/(app)/conhecimento/actions';
import { publishPage, restoreVersion } from '@/app/(app)/knowledge-actions';
import { Icon } from '@/components/icons';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';

/** Volta para onde a pessoa estava. Quem chegou por um link direto vai para a área da página. */
export function BackButton({ fallback }: { fallback: string }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Voltar"
      title="Voltar"
      onClick={() => (window.history.length > 1 && document.referrer.startsWith(window.location.origin) ? router.back() : router.push(fallback))}
      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-ctl text-fg-2 ring-1 ring-line hover:bg-fill-soft hover:text-fg"
    >
      <Icon name="voltar" className="size-4" />
    </button>
  );
}

export function NewSubpageButton({ parentId }: { parentId: number }) {
  const [pending, start] = useTransition();
  return (
    <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => createKnowledgePage({ parentId }))}>
      <Icon name="mais" />
      {pending ? 'Criando…' : 'Nova subpágina'}
    </Button>
  );
}

export function PageActions({ pageId, isSkill }: { pageId: number; isSkill: boolean }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await publishPage(pageId, '');
            toast(r.ok ? `Versão ${r.number} publicada.` : r.error);
            router.refresh();
          })
        }
      >
        Publicar versão
      </Button>
      <a href={`/paginas/${pageId}/exportar`} className="inline-flex h-8 items-center rounded-ctl px-3 text-[13px] font-medium text-fg-2 hover:bg-hover">Baixar .md</a>
      {isSkill ? <a href={`/paginas/${pageId}/exportar?formato=zip`} className="inline-flex h-8 items-center rounded-ctl px-3 text-[13px] font-medium text-fg-2 hover:bg-hover">Baixar skill (.zip)</a> : null}
    </div>
  );
}

export function RestoreButton({ versionId, number }: { versionId: number; number: number }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await restoreVersion(versionId);
          toast(r.ok ? `Texto da versão ${number} de volta na página. Publique quando estiver certo.` : r.error);
          // O editor guarda o estado próprio: recarregar mostra o texto restaurado.
          if (r.ok) window.location.reload();
        })
      }
      className="cursor-pointer text-[12.5px] font-medium text-accent hover:underline"
    >
      Restaurar
    </button>
  );
}
