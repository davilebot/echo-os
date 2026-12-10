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
      className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-ctl text-fg-2 transition-colors hover:bg-fill-soft hover:text-fg active:scale-[0.97]"
    >
      <Icon name="voltar" className="size-4" />
    </button>
  );
}

export function NewSubpageButton({ parentId }: { parentId: number }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => start(() => createKnowledgePage({ parentId }))} className="flex h-9 cursor-pointer items-center gap-2.5 rounded-ctl px-2 text-[13.5px] text-fg-3 transition-colors hover:bg-fill-soft hover:text-fg disabled:opacity-50">
      <Icon name="mais" className="size-4" />
      {pending ? 'Criando…' : 'Nova subpágina'}
    </button>
  );
}

/** Congela o texto de agora como nova versão. Fica no topo, ao lado de Mover. */
export function PublishButton({ pageId }: { pageId: number }) {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await publishPage(pageId, '');
          toast(r.ok ? `Versão ${r.number} publicada` : r.error);
          router.refresh();
        })
      }
    >
      {pending ? (
        'Publicando…'
      ) : (
        <>
          <span className="sm:hidden">Publicar</span>
          <span className="hidden sm:inline">Publicar versão</span>
        </>
      )}
    </Button>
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
