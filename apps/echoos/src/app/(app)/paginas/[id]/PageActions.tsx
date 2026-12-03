'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';

import { discontinuePage, publishPage, restoreVersion } from '@/app/(app)/knowledge-actions';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui';

export function PageActions({ pageId, isSkill, status }: { pageId: number; isSkill: boolean; status: string }) {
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
      {status !== 'descontinuada' ? (
        <Button
          variant="ghost"
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await discontinuePage(pageId);
              toast(r.ok ? 'Página descontinuada.' : r.error);
              router.refresh();
            })
          }
        >
          Descontinuar
        </Button>
      ) : null}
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
